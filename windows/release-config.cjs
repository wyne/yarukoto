// Merge this with tauri.conf.json only for the versioned release build.
const { VERSION: version, PUBLIC_KEY: pubkey } = process.env;
const config = { version };
if (pubkey) {
  config.bundle = { createUpdaterArtifacts: true };
  config.plugins = {
    updater: {
      pubkey: pubkey.trim(),
      requireSignedVersion: true,
      endpoints: ['https://github.com/wyne/yarukoto/releases/latest/download/windows.json'],
      windows: { installMode: 'passive' },
    },
  };
}
console.log(JSON.stringify(config));
