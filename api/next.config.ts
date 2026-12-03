import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Native / reflection-heavy packages must not be bundled: TypeORM relies on class names and metadata,
  // sharp and bcrypt ship native binaries.
  serverExternalPackages: ["typeorm", "pg", "bcrypt", "sharp", "nodemailer", "@aws-sdk/client-s3"],
  poweredByHeader: false,
};

export default nextConfig;
