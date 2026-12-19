export const fullS3Url = `${import.meta.env.VITE_S3_BASE_URL}/${import.meta.env.VITE_S3_BUCKET_NAME}`;

export const s3Url = (object: string) => {
  if (import.meta.env.MODE === "demo") {
    if (object.startsWith("disciplines/")) return "/icons/" + object.slice("disciplines/".length);
    if (object.startsWith("services/")) return "/img/" + object;
    return "/" + object;
  }
  return `${fullS3Url}/${object}`;
};