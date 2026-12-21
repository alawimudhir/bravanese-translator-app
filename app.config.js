// GitHub Pages build: `PAGES_BASE=/bravanese-translator-app npx expo export --platform web`
// makes a single-page static site served from that sub-path. Without PAGES_BASE
// the app.json settings (static output with the AI translator's API route) apply.
module.exports = ({ config }) => {
  const base = process.env.PAGES_BASE;
  if (!base) return config;
  return {
    ...config,
    web: { ...config.web, output: 'single' },
    plugins: (config.plugins || []).map((p) => (Array.isArray(p) && p[0] === 'expo-router' ? 'expo-router' : p)),
    experiments: { ...(config.experiments || {}), baseUrl: base },
  };
};
