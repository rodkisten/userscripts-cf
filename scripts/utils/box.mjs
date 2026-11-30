const ANSI = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  italic: "\x1b[3m",
  underline: "\x1b[4m",
  fg: {
    black: "\x1b[30m", red: "\x1b[31m", green: "\x1b[32m", yellow: "\x1b[33m",
    blue: "\x1b[34m", magenta: "\x1b[35m", cyan: "\x1b[36m", white: "\x1b[37m",
    brightBlack: "\x1b[90m", brightRed: "\x1b[91m", brightGreen: "\x1b[92m",
    brightYellow: "\x1b[93m", brightBlue: "\x1b[94m", brightMagenta: "\x1b[95m",
    brightCyan: "\x1b[96m", brightWhite: "\x1b[97m"
  },
  bg: {
    black: "\x1b[40m", red: "\x1b[41m", green: "\x1b[42m", yellow: "\x1b[43m",
    blue: "\x1b[44m", magenta: "\x1b[45m", cyan: "\x1b[46m", white: "\x1b[47m"
  }
};

const BORDERS = {
  single:  { tl: '┌', tr: '┐', bl: '└', br: '┘', h: '─', v: '│' },
  double:  { tl: '╔', tr: '╗', bl: '╚', br: '╝', h: '═', v: '║' },
  round:   { tl: '╭', tr: '╮', bl: '╰', br: '╯', h: '─', v: '│' },
  bold:    { tl: '┏', tr: '┓', bl: '┗', br: '┛', h: '━', v: '┃' },
  classic: { tl: '+', tr: '+', bl: '+', br: '+', h: '-', v: '|' },
  blocks:  { tl: '█', tr: '█', bl: '█', br: '█', h: '▀', v: '█', bh: '▄' },
  stars:   { tl: '*', tr: '*', bl: '*', br: '*', h: '*', v: '*' }
};

const stripAnsi = (str) => str.replace(/\x1b\[[0-9;]*m/g, '');
const visibleLength = (str) => [...stripAnsi(str)].length;

function hslToRgbAnsi(h, s = 100, l = 55) {
  s /= 100;
  l /= 100;
  const k = n => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const r = Math.round(255 * f(0));
  const g = Math.round(255 * f(8));
  const b = Math.round(255 * f(4));
  return `\x1b[38;2;${r};${g};${b}m`;
}

function rainbowText(text, phaseOffset = 0, step = 8) {
  let result = '';
  let hue = phaseOffset % 360;
  const tokens = text.split(/(\x1b\[[0-9;]*m)/g);
  for (const token of tokens) {
    if (token.startsWith('\x1b[')) {
      result += token;
    } else {
      for (const char of token) {
        if (char !== ' ' && char !== '\n') {
          result += hslToRgbAnsi(hue) + char;
          hue = (hue + step) % 360;
        } else {
          result += char;
        }
      }
    }
  }
  return result + ANSI.reset;
}

function wrapText(text, maxWidth) {
  const rawLines = text.split('\n');
  const wrapped = [];

  for (const line of rawLines) {
    if (visibleLength(line) <= maxWidth) {
      wrapped.push(line);
      continue;
    }

    const words = line.split(' ');
    let currentLine = '';
    let activeAnsi = '';

    for (const word of words) {
      const testLine = currentLine ? `${currentLine} ${word}` : word;
      if (visibleLength(testLine) <= maxWidth) {
        currentLine = testLine;
      } else {
        if (currentLine) {
          wrapped.push(currentLine + ANSI.reset);
        }
        if (visibleLength(word) > maxWidth) {
          let chunk = '';
          for (const char of [...stripAnsi(word)]) {
            if (visibleLength(chunk + char) > maxWidth) {
              wrapped.push(activeAnsi + chunk + ANSI.reset);
              chunk = char;
            } else {
              chunk += char;
            }
          }
          currentLine = activeAnsi + chunk;
        } else {
          currentLine = activeAnsi + word;
        }
      }
      const matches = word.match(/\x1b\[[0-9;]*m/g);
      if (matches) {
        for (const m of matches) {
          activeAnsi = m === ANSI.reset ? '' : activeAnsi + m;
        }
      }
    }
    if (currentLine) wrapped.push(currentLine + ANSI.reset);
  }
  return wrapped;
}

export function createBox(content, options = {}) {
  const {
    border = 'round',
    borderColor = 'cyan',
    title = '',
    titleColor = 'brightYellow',
    padding = 1,
    margin = 0,
    align = 'left',
    fullWidth = false,
    headerText = '',
    footerText = ''
  } = options;

  const termWidth = process.stdout.columns || 80;
  const b = BORDERS[border] || BORDERS.round;
  const bottomH = b.bh || b.h;
  const isRainbow = borderColor === 'rainbow';
  const bColorCode = isRainbow ? '' : (ANSI.fg[borderColor] || ANSI.fg.white);

  const padX = ' '.repeat(padding * 2);
  const marginStr = ' '.repeat(margin);
  
  const maxBoxWidth = Math.max(10, termWidth - margin);
  const maxInnerWidth = Math.max(4, maxBoxWidth - 2 - (padding * 4));

  const lines = wrapText(content, maxInnerWidth);
  const longestLine = Math.max(
    ...lines.map(visibleLength),
    title ? visibleLength(title) + 2 : 0
  );

  const innerContentWidth = fullWidth 
    ? maxInnerWidth 
    : Math.min(maxInnerWidth, longestLine);

  const totalInnerWidth = innerContentWidth + (padding * 4);

  const colorizeBorder = (str, offset = 0) => 
    isRainbow ? rainbowText(str, offset, 4) : `${bColorCode}${str}${ANSI.reset}`;

  const output = [];

  if (headerText) {
    wrapText(headerText, maxBoxWidth).forEach(l => output.push(`${marginStr}${l}`));
  }

  let topBar = '';
  if (title) {
    const cleanTitle = ` ${title} `;
    const tLen = visibleLength(cleanTitle);
    const remaining = Math.max(0, totalInnerWidth - tLen - 1);
    const tColor = titleColor === 'rainbow' 
      ? rainbowText(cleanTitle, 40) 
      : `${ANSI.bold}${ANSI.fg[titleColor] || ANSI.fg.white}${cleanTitle}${ANSI.reset}`;

    topBar = colorizeBorder(b.tl + b.h, 0) + tColor + colorizeBorder(b.h.repeat(remaining) + b.tr, 90);
  } else {
    topBar = colorizeBorder(b.tl + b.h.repeat(totalInnerWidth) + b.tr, 0);
  }
  output.push(`${marginStr}${topBar}`);

  const emptyRow = colorizeBorder(b.v, 20) + ' '.repeat(totalInnerWidth) + colorizeBorder(b.v, 180);
  for (let i = 0; i < padding; i++) output.push(`${marginStr}${emptyRow}`);

  lines.forEach((line, idx) => {
    const vLen = visibleLength(line);
    const freeSpace = Math.max(0, innerContentWidth - vLen);
    let leftPad = 0;
    let rightPad = freeSpace;

    if (align === 'center') {
      leftPad = Math.floor(freeSpace / 2);
      rightPad = freeSpace - leftPad;
    } else if (align === 'right') {
      leftPad = freeSpace;
      rightPad = 0;
    }

    const rowContent = `${padX}${' '.repeat(leftPad)}${line}${ANSI.reset}${' '.repeat(rightPad)}${padX}`;
    const hueShift = (idx + 1) * 15;
    const leftBorder = colorizeBorder(b.v, hueShift);
    const rightBorder = colorizeBorder(b.v, hueShift + 180);

    output.push(`${marginStr}${leftBorder}${rowContent}${rightBorder}`);
  });

  for (let i = 0; i < padding; i++) output.push(`${marginStr}${emptyRow}`);

  const bottomBar = colorizeBorder(b.bl + bottomH.repeat(totalInnerWidth) + b.br, 240);
  output.push(`${marginStr}${bottomBar}`);

  if (footerText) {
    wrapText(footerText, maxBoxWidth).forEach(l => output.push(`${marginStr}${l}`));
  }

  return output.join('\n');
}

console.clear();
console.log(rainbowText('=== TERMINAL ASCII BOX GENERATOR - KITCHEN SINK ===', 0, 6) + '\n');

console.log(createBox(
  `Este script detecta automaticamente a largura do seu terminal (${ANSI.bold}${ANSI.fg.brightCyan}${process.stdout.columns || 80} colunas${ANSI.reset}).\n` +
  `Você pode misturar ${ANSI.fg.brightGreen}verde${ANSI.reset}, ${ANSI.fg.brightRed}vermelho${ANSI.reset}, ${ANSI.bg.blue}${ANSI.fg.white} fundos ${ANSI.reset} e até ${rainbowText('texto arco-íris dentro da caixa')} sem quebrar o alinhamento!`,
  {
    border: 'double',
    borderColor: 'rainbow',
    title: '✨ CAIXA RAINBOW RESPONSIVA ✨',
    titleColor: 'rainbow',
    align: 'center',
    fullWidth: true,
    padding: 1,
    headerText: `${ANSI.bold}${ANSI.fg.brightMagenta}▲ TEXTO EXTERNO SUPERIOR:${ANSI.reset} ${ANSI.dim}Status do sistema operacional em tempo real${ANSI.reset}`,
    footerText: `${ANSI.fg.brightYellow}▼ TEXTO EXTERNO INFERIOR:${ANSI.reset} ${ANSI.italic}Pressione Ctrl+C ou redimensione o terminal e rode novamente.${ANSI.reset}\n`
  }
));

console.log(createBox(
  `${ANSI.bold}${ANSI.fg.green}✔ Deploy concluído com sucesso!${ANSI.reset}\n` +
  `Endpoint: ${ANSI.underline}${ANSI.fg.cyan}https://api.exemplo.com/v2${ANSI.reset}\n` +
  `Latência: ${ANSI.fg.yellow}14ms${ANSI.reset}`,
  {
    border: 'round',
    borderColor: 'brightGreen',
    title: 'STATUS API',
    titleColor: 'brightGreen',
    margin: 2,
    padding: 1
  }
));
console.log('');

console.log(createBox(
  `${ANSI.bold}${ANSI.fg.brightRed}ATENÇÃO:${ANSI.reset} Uso de memória acima de ${ANSI.bg.red}${ANSI.fg.brightWhite} 92% ${ANSI.reset}. ` +
  `Este parágrafo é propositalmente longo para demonstrar como o algoritmo realiza a quebra automática de linha (word-wrap) respeitando perfeitamente as margens do terminal sem cortar palavras ou vazar códigos ANSI.`,
  {
    border: 'bold',
    borderColor: 'red',
    title: '⚠ ALERTA CRÍTICO',
    titleColor: 'brightRed',
    fullWidth: true
  }
));
console.log('');

console.log(createBox(
  `${ANSI.fg.brightCyan}Estilo Blocks (Blocos sólidos)${ANSI.reset}\n` +
  `${ANSI.fg.brightYellow}Alinhamento: Direita (Right)${ANSI.reset}\n` +
  `${rainbowText('Borda sólida com topo e base distintos')}`,
  {
    border: 'blocks',
    borderColor: 'brightBlue',
    align: 'right',
    padding: 1
  }
));
console.log('');

const styles = [
  { border: 'single', color: 'cyan', label: 'Borda Single (Padrão)' },
  { border: 'classic', color: 'yellow', label: 'Borda Classic (+ - |)' },
  { border: 'stars', color: 'magenta', label: 'Borda Stars (* * *)' }
];

for (const s of styles) {
  console.log(createBox(
    `Exemplo de caixa utilizando o estilo ${ANSI.bold}${s.label}${ANSI.reset}.`,
    { border: s.border, borderColor: s.color, padding: 0, margin: 1 }
  ));
}
