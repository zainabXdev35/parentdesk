// Persistent file storage using Cloudinary (authenticated raw assets, short-lived signed URLs).
// Gracefully disabled when CLOUDINARY_* env vars are omitted (local/offline dev and tests).
import { v2 as cloudinary } from 'cloudinary';
import { env } from '../config/env.js';

let configured = false;
export const isStorageConfigured = () =>
  Boolean(env.cloudinaryCloudName && env.cloudinaryApiKey && env.cloudinaryApiSecret);

function client() {
  if (!configured) {
    cloudinary.config({
      cloud_name: env.cloudinaryCloudName,
      api_key: env.cloudinaryApiKey,
      api_secret: env.cloudinaryApiSecret,
      secure: true,
    });
    configured = true;
  }
  return cloudinary;
}

export async function uploadRawBuffer({ buffer, schoolId, folder = 'documents', filename = 'file' }) {
  if (!isStorageConfigured()) return null;
  const c = client();
  const safeName = String(filename || 'file').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
  return new Promise((resolve, reject) => {
    const stream = c.uploader.upload_stream(
      {
        resource_type: 'raw',
        type: 'authenticated',
        folder: `parentdesk/${schoolId}/${folder}`,
        public_id: `${Date.now()}-${safeName}`,
      },
      (err, res) => (err ? reject(err) : resolve({ publicId: res.public_id, bytes: res.bytes })),
    );
    stream.end(buffer);
  });
}

export function getSignedDownloadUrl(publicId, { resourceType = 'raw', ttlSeconds = 300 } = {}) {
  if (!isStorageConfigured() || !publicId) return null;
  const c = client();
  return c.url(publicId, {
    resource_type: resourceType,
    type: 'authenticated',
    sign_url: true,
    secure: true,
    expires_at: Math.floor(Date.now() / 1000) + ttlSeconds,
  });
}

export async function deleteStoredFile(publicId, { resourceType = 'raw' } = {}) {
  if (!isStorageConfigured() || !publicId) return;
  const c = client();
  await c.uploader.destroy(publicId, { resource_type: resourceType, type: 'authenticated', invalidate: true });
}
