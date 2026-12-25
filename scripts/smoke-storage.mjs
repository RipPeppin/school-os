// The off-server storage scripts/smoke.sh backs up to, as docs/deploy.md tells a host to set it up: a
// bucket that keeps old versions, and a key for the server that can't delete them.
// Usage: node smoke-storage.mjs setup | wipe | undelete   (in the app image, which has the S3 client)
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  ListObjectVersionsCommand,
  PutBucketPolicyCommand,
  PutBucketVersioningCommand,
  S3Client,
} from "@aws-sdk/client-s3";

const Bucket = "copies";
const as = (accessKeyId, secretAccessKey) =>
  new S3Client({
    endpoint: process.env.STORAGE ?? "http://storage:7070",
    region: "us-east-1",
    forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey },
  });
const owner = as("owner", "owner-secret");
const server = as("server", "server-secret");
const versions = async () => {
  const { Versions = [], DeleteMarkers = [] } = await owner.send(
    new ListObjectVersionsCommand({ Bucket }),
  );
  return { Versions, DeleteMarkers };
};
const remove = (client, { Key, VersionId }) =>
  client.send(new DeleteObjectCommand({ Bucket, Key, VersionId }));

const steps = {
  async setup() {
    await owner.send(new CreateBucketCommand({ Bucket, ObjectOwnership: "BucketOwnerEnforced" }));
    await owner.send(
      new PutBucketVersioningCommand({
        Bucket,
        VersioningConfiguration: { Status: "Enabled" },
      }),
    );
    const allow = (Action, Resource) => ({
      Effect: "Allow",
      Principal: { AWS: ["server"] },
      Action,
      Resource,
    });
    await owner.send(
      new PutBucketPolicyCommand({
        Bucket,
        Policy: JSON.stringify({
          Version: "2012-10-17",
          Statement: [
            allow(["s3:ListBucket", "s3:GetBucketLocation"], `arn:aws:s3:::${Bucket}`),
            allow(["s3:GetObject", "s3:PutObject", "s3:DeleteObject"], `arn:aws:s3:::${Bucket}/*`),
          ],
        }),
      }),
    );
  },
  // Someone with the server's key deletes everything they can, first for good, then by name.
  async wipe() {
    const { Versions } = await versions();
    if (!Versions.length) throw new Error("nothing to wipe");
    for (const version of Versions) {
      const gone = await remove(server, version).then(
        () => true,
        () => false,
      );
      if (gone) throw new Error("the server's key deleted a version for good");
    }
    for (const { Key, IsLatest } of Versions) if (IsLatest) await remove(server, { Key });
  },
  // The owner brings it back with their own key: removing a delete marker shows the version under it.
  async undelete() {
    for (const marker of (await versions()).DeleteMarkers)
      if (marker.IsLatest) await remove(owner, marker);
  },
};
await steps[process.argv[2]]();
