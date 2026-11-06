# Taikyoku Clock mobile app

The iPhone, iPad and Android app, built with React Native and Expo. It replaces the Capacitor app in `../ios` as the version for the stores. The web version in `../src` is separate and unchanged.

## Run it

You need Node 22, plus Xcode for iOS or Android Studio for Android.

```bash
npm install
npm run ios
```

```bash
npm run android
```

The `ios/` and `android/` folders are generated and ignored by git. Change native settings in `app.json`, then regenerate them with `npx expo prebuild --clean`.

## Check it

```bash
npm test
npm run typecheck
npx expo-doctor
```

## Project layout

```
App.tsx                    startup, layout, settings flow
src/engine.ts              clock rules, formatting, settings parsing (no React Native)
src/engine.test.ts         tests for the clock rules
src/effects.ts             sound, speech, haptics, keep-awake, tick timer
src/storage.ts             saved settings and presets
src/themes.ts              colours and fonts
src/components/            the clock halves, control rail and settings sheet
scripts/make-assets.mjs    generates Android icon layers, splash image and tones
```

To publish, follow [STORE.md](STORE.md).
