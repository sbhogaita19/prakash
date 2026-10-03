# Third-party notices (Prakash native Android edition)

The Android edition of Prakash bundles the open-source software below. Prakash itself is a personal project; see `LICENSE`.

| Component | Version | Licence | Source |
|---|---|---|---|
| Capacitor core, Android runtime | 8.5.2 | MIT | https://github.com/ionic-team/capacitor |
| @capacitor/app | 8.1.1 | MIT | https://github.com/ionic-team/capacitor-plugins |
| @capacitor/filesystem | 8.1.3 | MIT | https://github.com/ionic-team/capacitor-filesystem |
| @capacitor/share | 8.0.2 | MIT | https://github.com/ionic-team/capacitor-plugins |
| @capacitor/local-notifications | 8.3.1 | MIT | https://github.com/ionic-team/capacitor-local-notifications |
| **@capgo/capacitor-health** | **8.11.4** | **MPL-2.0** | https://github.com/Cap-go/capacitor-health |

The MIT licence texts ship inside each package (`node_modules/<package>/LICENSE`) and are retained there.

## Mozilla Public License 2.0 component (@capgo/capacitor-health)

- Copyright and licence notices of the plugin are retained unchanged in the package (`node_modules/@capgo/capacitor-health/LICENSE`).
- **Prakash does not modify any file of this plugin.** The exact source used is the published npm package
  `@capgo/capacitor-health@8.11.4` (`npm pack @capgo/capacitor-health@8.11.4`), also available at the repository above.
  Anyone who receives the app can obtain that source from there.
- MPL-2.0 applies at file level. Prakash's own files that use the plugin (`native/prakash-health.js` and others) are separate
  files and are not covered by the MPL.
- Full licence text: https://www.mozilla.org/MPL/2.0/

## What the app reads
Daily step totals from Android Health Connect (read permission for steps only), on the device. Nothing is sent anywhere.

## @capacitor-firebase/authentication 8.5.2 (Apache-2.0)
Native Google sign-in for the Android app (Android Credential Manager sheet). Used unmodified, Google provider only, `skipNativeAuth`: the plugin only returns a Google ID token; sign-in to Firebase is done by the Firebase web SDK. Source: https://github.com/capawesome-team/capacitor-firebase
It brings Google Play services and Firebase Authentication libraries (Google, Apache-2.0). Sync itself is optional and off unless the account page is used.
