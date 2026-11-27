// The app's config is app.json. This file changes it in one case only: a build for one's own iPhone signed by a free Apple ID (Xcode's
// "Personal Team"), before the Apple Developer Program. SINKO_PERSONAL_TEAM then holds that team's id (Xcode > Settings > Accounts, or
// `defaults read com.apple.dt.Xcode IDEProvisioningTeamByIdentifier`), and the build gets identifiers of its own, bh.ioai.sinko.dev and
// its widgets and App Group, so that bh.ioai.sinko is never registered by a personal team and stays free for the paid one. See
// RELEASING.md, "Before the Developer Program: your own iPhone".
//
// Give SINKO_PERSONAL_TEAM on the command line, never in the shell's profile: eas-cli reads this config on this Mac, and would sign for
// the .dev identifiers. EAS's own builders (EAS_BUILD) ignore it.
import type { ConfigContext, ExpoConfig } from 'expo/config';

export default ({ config }: ConfigContext): ExpoConfig => {
  const base = config as ExpoConfig;
  const team = process.env.SINKO_PERSONAL_TEAM;
  if (!team || process.env.EAS_BUILD) return base;
  const bundleIdentifier = base.ios!.bundleIdentifier + '.dev';
  return {
    ...base,
    ios: { ...base.ios, bundleIdentifier, appleTeamId: team },
    plugins: base.plugins!.map((p) => Array.isArray(p) && p[0] === 'expo-widgets'
      ? [p[0], { ...p[1], bundleIdentifier: bundleIdentifier + '.widgets', groupIdentifier: 'group.' + bundleIdentifier }]
      : p),
  };
};
