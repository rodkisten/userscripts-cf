import path from 'node:path';
import type { Plugin } from 'vite';

interface FileBannerOptions {
  /** Extensões alvo (padrão: js, jsx, ts, tsx, vue, svelte, css) */
  extensions?: string[];
  /** Ignorar node_modules (padrão: true) */
  ignoreNodeModules?: boolean;
  /** Habilitar apenas no build ou também no dev server (padrão: true = ambos) */
  enableInDev?: boolean;
}

export function fileBannersPlugin(options: FileBannerOptions = {}): Plugin {
  const {
    extensions = ['.js', '.jsx', '.ts', '.tsx', '.vue', '.svelte', '.css'],
    ignoreNodeModules = true,
    enableInDev = true,
  } = options;

  let rootDir = process.cwd();
  let isBuild = false;

  const createBanner = (label: string, position: 'INÍCIO' | 'FIM') => {
    const line = '█'.repeat(80);
    const border = '═'.repeat(78);
    const title = `  [${position}] ARQUIVO: ${label}`;
    
    return [
      `/*${line}`,
      `╔${border}╗`,
      `║${title.padEnd(78, ' ')}║`,
      `╚${border}╝`,
      `${line}*/`,
    ].join('\n');
  };

  return {
    name: 'vite-plugin-file-banners',
    // 'post' garante que roda depois do TypeScript/JSX/Vue ser transpilado para JS válido
    enforce: 'post',

    configResolved(config) {
      rootDir = config.root;
      isBuild = config.command === 'build';
    },

    transform(code, id) {
      if (!isBuild && !enableInDev) return null;

      // Remove query params do Vite (ex: ?v=1234 ou ?vue&type=script)
      const cleanId = id.split('?')[0];

      if (ignoreNodeModules && cleanId.includes('node_modules')) {
        return null;
      }

      // Ignora módulos virtuais internos do Vite (\0)
      if (cleanId.startsWith('\0')) {
        return null;
      }

      const ext = path.extname(cleanId);
      if (!extensions.includes(ext)) {
        return null;
      }

      // Caminho relativo limpo (ex: src/components/Button.tsx)
      const relativePath = path.relative(rootDir, cleanId).replace(/\\/g, '/');

      const topBanner = createBanner(relativePath, 'INÍCIO');
      const bottomBanner = createBanner(relativePath, 'FIM');

      return {
        code: `${topBanner}\n\n${code}\n\n${bottomBanner}\n`,
        map: null, // Evita quebrar source maps existentes se não houver transformação de AST
      };
    },
  };
}
