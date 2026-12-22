import { defineConfig } from 'astro/config'

// Where GitHub Pages serves the site. CI passes what actions/configure-pages
// reads from the repository's settings, so a fork or another domain needs no
// change here; these are the values of eggplants/rev-awesome-list
const { SITE_URL, BASE_PATH } = process.env

export default defineConfig({
  site: SITE_URL || 'https://egpl.dev',
  // Empty for a site at the root of its domain
  base: BASE_PATH === undefined ? '/rev-awesome-list' : BASE_PATH || '/',
})
