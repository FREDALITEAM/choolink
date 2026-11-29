import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Native / reflection-heavy packages must not be bundled: TypeORM relies on class names and metadata,
  // sharp and bcrypt ship native binaries.
  serverExternalPackages: ["typeorm", "pg", "bcrypt", "sharp", "nodemailer", "@aws-sdk/client-s3"],
  poweredByHeader: false,
  // Development only: the local storage driver serves photos from /uploads. The browser must be allowed to READ their pixels
  // (the QR-card PDF is drawn on a canvas), which needs a CORS header. Production photos come from the storage bucket, which has its own CORS rule.
  async headers() {
    if (process.env.NODE_ENV === "production") return [];
    return [{
      source: "/uploads/:path*",
      headers: [
        { key: "Access-Control-Allow-Origin", value: "http://localhost:3001" },
        { key: "Vary", value: "Origin" },
      ],
    }];
  },
};

export default nextConfig;
