import type { NextConfig } from "next";

// App pública multi-restaurante: un único servidor sirve todas las webs y
// decide cuál pintar por el dominio de la petición (ver src/proxy.ts).
const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
};

export default nextConfig;
