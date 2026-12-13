import { S3Client, ListObjectsV2Command } from "@aws-sdk/client-s3";
import { S3DirectoryOperations } from "../../src/storage/drivers/s3/operations/S3DirectoryOperations.js";

export default {
  async fetch(request) {
    const client = new S3Client({
      endpoint: "https://storage.invalid",
      region: "auto",
      forcePathStyle: true,
      credentials: { accessKeyId: "fixture", secretAccessKey: "fixture" },
      maxAttempts: 1,
    });
    try {
      if (new URL(request.url).pathname === "/denied") {
        await client.send(new ListObjectsV2Command({ Bucket: "denied" }));
        return new Response("unexpected success");
      }
      const directory = new S3DirectoryOperations(client, { bucket_name: "fixture" });
      const result = await directory.listDirectory("", {
        mount: { id: 1, mount_path: "/documents", storage_type: "S3" },
        path: "/documents/", subPath: "/", refresh: true,
      });
      return Response.json(result.items.map(({ name, isDirectory }) => [name, isDirectory]));
    } catch (error) {
      return Response.json({ name: error.name, message: error.message }, { status: error.$metadata?.httpStatusCode ?? 500 });
    }
  },
};

// Required by the workflow binding in the production Wrangler configuration.
export class JobWorkflow {}
