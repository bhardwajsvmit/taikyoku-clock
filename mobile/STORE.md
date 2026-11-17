# Publishing Taikyoku Clock

These steps need your developer accounts, so only you can do them. Run the commands from this `mobile/` folder.

## 1. Accounts

| Store | Account | Cost at last check |
|---|---|---|
| App Store | [Apple Developer Program](https://developer.apple.com/programs/) | US$99 per year |
| Google Play | [Play Console](https://play.google.com/console/signup) | US$25 once |

New personal Play Console accounts may have to run a closed test with a minimum number of testers before going to production. Check the current rule when you sign up, because it can add about two weeks.

## 2. Decide the app ID

`app.json` uses `app.taikyoku.clock` for both stores. You can't change it after the first release, so replace it now if you'd prefer one based on a domain you own. Each store then has to accept the ID as available.

## 3. Build and upload

[EAS](https://docs.expo.dev/build/introduction/) builds and signs both apps in the cloud. Its first run creates the signing keys for you.

```bash
npx eas-cli@latest login
```

```bash
npx eas-cli@latest build --platform all --profile production
```

```bash
npx eas-cli@latest submit --platform ios --latest
```

```bash
npx eas-cli@latest submit --platform android --latest
```

Create the app record in App Store Connect and in the Play Console first. Google requires the very first Android upload to be done by hand in the Play Console, so download the `.aab` from EAS for that one.

## 4. Store listing

Suggested text, which you should edit to suit:

- **Name:** Taikyoku Clock
- **Subtitle (iOS, 30 characters):** Game clock for Go and chess
- **Short description (Android, 80 characters):** Two-player game clock for Go, chess and shogi, with byo-yomi and spoken countdowns.
- **Description:** Taikyoku Clock is a two-player clock for Go, chess, shogi and other board games. It supports Japanese and Canadian byo-yomi, Fischer increment, Bronstein, simple delay, sudden death and hourglass, plus multi-stage controls such as 90 minutes for 40 moves. Set a time handicap, undo a mistaken tap, and see how long each move took. Choose a spoken countdown, beeps or silence. The app works offline, with no account and no ads.
- **Category:** Utilities is the suggested choice, because this is a tool for playing board games rather than a game. Some regions add licensing rules for apps in the Games category.
- **Age rating:** complete the questionnaires; the app has no objectionable content.

You also need:

- **Screenshots:** iPhone, iPad and Android phone. Check each store's current size list. Start-screen captures at Apple's largest sizes (iPhone 1320 × 2868, iPad 2064 × 2752) are in `store/screenshots/`. Apple needs at least one per device size and allows up to 10.
- **Android feature graphic:** 1024 × 500.
- **Support URL (Apple):** any page where players can reach you.
- **Privacy policy URL (both stores):** see section 5.

## 5. Privacy answers

The app has no accounts, analytics, ads or network code of its own. Its settings stay on the device. Based on that:

- **App Store privacy label:** Data Not Collected.
- **Play Data safety form:** no data collected or shared.

Recheck these answers if you later add analytics, crash reporting or ads.

The privacy policy is in [PRIVACY.md](PRIVACY.md). Once it's pushed to `main`, use these public addresses:

- **Privacy policy URL:** https://github.com/bhardwajsvmit/taikyoku-clock/blob/main/mobile/PRIVACY.md
- **Support URL:** https://github.com/bhardwajsvmit/taikyoku-clock/issues

## 6. Test on real devices before submitting

Install the build from TestFlight on an iPhone, and use Play's internal testing track on Android. A simulator can't confirm these:

- [ ] Haptics on an iPhone and on an Android phone
- [ ] Spoken countdown and beeps with the iPhone's ring switch on silent
- [ ] Spoken countdown with music playing (the music should keep playing)
- [ ] The clock keeps correct time after locking the phone mid-game and returning
- [ ] The screen stays on while a clock runs, and can sleep once it is paused
- [ ] An iPad in Split View, and an Android tablet or foldable if you have one

## Releasing updates

Raise `version` in `app.json` for each release. The production EAS profile increases the build numbers automatically, but `appVersionSource` is `local`, so commit the changed `app.json` after building.
