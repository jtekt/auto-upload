import fs from "fs";
import path from "path";
import axios, { AxiosRequestConfig } from "axios";
import FormData from "form-data";
import { parse } from "csv-parse/sync";
import postgres from "postgres";
import { Client } from "minio";
import { HttpSettings, PostgresSettings, S3Settings } from "./settings";
import { BrowserWindow } from "electron";
import { loadConfig } from "./configHandler";
import { processedDirName } from "./constants";

export const parseCsv = (path: string) => {
  const fileText = fs.readFileSync(path, { encoding: "utf-8" }).toString();
  const options = {
    skip_empty_lines: true,
    trim: true,
    columns: true,
    cast: true,
    bom: true,
  };
  return parse(fileText, options);
};

export const postFile = async (path: string, config: HttpSettings) => {
  const { url, field, fields, headers } = config;

  const options: AxiosRequestConfig = {
    headers: {},
  };
  const form = new FormData();
  form.append(field, fs.createReadStream(path));

  for (const { key, value } of fields) form.append(key, value);
  for (const { key, value } of headers) options.headers[key] = value;

  return axios.post(url, form, options);
};

export const s3Upload = async (
  originalFilePath: string,
  config: S3Settings
) => {
  const { endPoint, port, useSSL, bucket, secretKey, accessKey } = config;
  const minioClient = new Client({
    endPoint,
    accessKey,
    secretKey,
    port,
    useSSL,
  });

  const { path: watchedDirPath } = loadConfig();

  const key = path
    .relative(watchedDirPath, originalFilePath)
    .replace(/\\/g, "/");

  return minioClient.fPutObject(bucket, key, originalFilePath);
};

export const postJson = async (json: any[], config: HttpSettings) => {
  const { url, headers } = config;

  const options: AxiosRequestConfig = {
    headers: {},
  };
  for (const { key, value } of headers) options.headers[key] = value;

  return axios.post(url, json, options);
};

export const moveFile = (originalFilePath: string) => {
  const { path: watchedDirPath } = loadConfig();
  const originalRelativePath = path.relative(watchedDirPath, originalFilePath);

  const newFilePath = path.join(
    watchedDirPath,
    processedDirName,
    originalRelativePath
  );

  const { dir } = path.parse(newFilePath);

  const destDirPath = path.resolve(dir);
  if (!fs.existsSync(destDirPath))
    fs.mkdirSync(destDirPath, { recursive: true });
  fs.renameSync(originalFilePath, newFilePath);
};

export const importToPostgres = async (
  records: any[],
  config: PostgresSettings
) => {
  const { host, port, username, password, database, table, ssl } = config;
  const sql = postgres({
    host,
    port,
    username,
    password,
    database,
    ssl,
  });
  try {
    await sql`INSERT INTO ${sql(table)} ${sql(records)}`;
  } finally {
    await sql.end();
  }
};

type UploadFeedback = {
  path: string;
  time: Date;
  success: boolean;
  error?: string;
};

export const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

// The window can be closed while the app keeps running (macOS), so do not assume it exists
export const notifyUi = (payload: UploadFeedback) => {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send("post", payload);
  }
};

// Files uploaded during this session, with their modification time when uploaded.
// Used to avoid uploading the same unchanged file again when it is not moved away after processing.
const uploadedFiles = new Map<string, number>();

// Files whose last upload attempt failed, so that they can be retried
export const failedFiles = new Set<string>();

export const handleFile = async (filePath: string) => {
  const {
    moveProcessed = false,
    parser = null,
    target = "http",
    postgres,
    http,
    s3,
  } = loadConfig();

  const uiFeedbackPayload: UploadFeedback = {
    path: filePath,
    time: new Date(),
    success: false,
  };

  const mtimeMs = fs.statSync(filePath, { throwIfNoEntry: false })?.mtimeMs;
  if (!moveProcessed && mtimeMs !== undefined && uploadedFiles.get(filePath) === mtimeMs)
    return;

  try {
    if (parser) {
      const json = parseCsv(filePath);
      if (target === "postgres") await importToPostgres(json, postgres);
      if (target === "http") await postJson(json, http);
    } else {
      if (target === "s3") await s3Upload(filePath, s3);
      else await postFile(filePath, http);
    }

    if (moveProcessed) moveFile(filePath);
    else uploadedFiles.set(filePath, mtimeMs);

    failedFiles.delete(filePath);
    uiFeedbackPayload.success = true;
  } catch (error) {
    console.error(error);
    if (fs.existsSync(filePath)) failedFiles.add(filePath);
    uiFeedbackPayload.success = false;
    uiFeedbackPayload.error = errorMessage(error);
  } finally {
    notifyUi(uiFeedbackPayload);
  }
};
