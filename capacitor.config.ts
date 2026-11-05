import type { CapacitorConfig } from "@capacitor/cli";

/**
 * Android APK 打包配置（Capacitor）。
 * - webDir 指向 vite build 产物 dist/
 * - allowMixedContent：App 内页面是 https://localhost，数据接口走局域网 http://电脑IP:8794，
 *   必须放开混合内容；AndroidManifest 里还要开 usesCleartextTraffic。
 * - 接口地址：App 内「接口电脑」切换器优先（localStorage work-project-target-machine），
 *   构建期可用 VITE_CHAT_API_URL 注入默认电脑地址，如：
 *   VITE_CHAT_API_URL=http://192.168.1.10:8794 npm run apk:debug
 */
const config: CapacitorConfig = {
  appId: "com.feudal.feudal3d",
  appName: "Feudal3D",
  webDir: "dist",
  android: {
    allowMixedContent: true,
  },
};

export default config;
