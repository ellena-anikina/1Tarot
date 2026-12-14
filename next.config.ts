import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,

  // Индексация открыта: сайт в поиске. Заголовков X-Robots-Tag: noindex здесь нет намеренно
  // (решено 14.12.2026). Если понадобится закрыть от поиска временную копию, это делается
  // настройками хостинга, а не кодом боевого сайта.
};

export default nextConfig;
