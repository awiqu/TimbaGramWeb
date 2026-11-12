import DefaultTheme from 'vitepress/theme';
import Layout from './Layout.vue';
import { handleDocumentationLink } from './links';
import './custom.css';

// VitePress installs its router on window in the capture phase before enhanceApp.
// Register while the theme module loads so WebView navigation can run first.
if (typeof window !== 'undefined') window.addEventListener('click', handleDocumentationLink, true);

export default { extends: DefaultTheme, Layout };
