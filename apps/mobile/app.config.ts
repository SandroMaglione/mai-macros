import type { ExpoConfig } from "expo/config";
import "tsx/cjs";

const iconBackground = "#111111";
const appBackground = iconBackground;
const appVersion = "1.0.0";

export default {
  name: "Mai Macros",
  slug: "mai-mobile",
  version: appVersion,
  platforms: ["ios", "android"],
  orientation: "portrait",
  icon: "./assets/images/icon.png",
  scheme: "mai",
  userInterfaceStyle: "dark",
  ios: {
    bundleIdentifier: "app.mai.mobile",
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    package: "app.mai.mobile",
    adaptiveIcon: {
      backgroundColor: iconBackground,
      foregroundImage: "./assets/images/android-icon-foreground.png",
      monochromeImage: "./assets/images/android-icon-monochrome.png",
    },
    predictiveBackGestureEnabled: false,
  },
  plugins: [
    "expo-router",
    "expo-secure-store",
    "expo-web-browser",
    [
      "expo-status-bar",
      {
        style: "light",
      },
    ],
    [
      "expo-splash-screen",
      {
        backgroundColor: appBackground,
        image: "./assets/images/splash-icon.png",
        imageWidth: 76,
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
  },
  extra: {
    router: {},
    eas: {
      projectId: "30108e25-a43c-49ce-8e61-55a97499744e",
    },
  },
} satisfies ExpoConfig;
