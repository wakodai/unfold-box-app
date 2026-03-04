import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Strict Modeが開発時にWebGLコンポーネントを二重マウントしてContext Lostを引き起こすため無効化
  reactStrictMode: false,
};

export default nextConfig;
