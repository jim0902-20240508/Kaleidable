const MARKDOWN_EXTENSIONS = ['md', 'markdown', 'mdown', 'mkd'];
const LINE_COMMENT_PREFIXES = ['//', '#', '--', '%'];
const BLOCK_COMMENT_PAIRS = [
  { start: '/*', end: '*/' },
  { start: '<!--', end: '-->' },
  { start: '"""', end: '"""' },
  { start: "'''", end: "'''" },
  { start: '=begin', end: '=end' },
  { start: '{-', end: '-}' }
];
const TRAILING_BLOCK_COMMENT_PAIRS = BLOCK_COMMENT_PAIRS.filter(pair => pair.start === '/*' || pair.start === '<!--');
const STRING_QUOTES = ['"', "'", '`'];
const BLOCK_COMMENT_LEADERS = [' ', '\t', ';', '{', '}', '(', ')', ','];

function isBlank(character) {
  return character === ' ' || character === '\t';
}

export function parseHeadingSegment(segment, baseColumn = 0) {
  let index = 0;
  const length = segment.length;
  while (index < length && isBlank(segment[index])) {
    index++;
  }
  if (index >= length || segment[index] !== '#') {
    return null;
  }
  const hashStart = index;
  let hashCount = 0;
  while (index < length && segment[index] === '#' && hashCount < 9) {
    hashCount++;
    index++;
  }
  if (index < length && !isBlank(segment[index])) {
    return null;
  }
  while (index < length && isBlank(segment[index])) {
    index++;
  }
  const titleText = segment.slice(index).trimEnd();
  if (!titleText) {
    return null;
  }
  return {
    level: hashCount,
    text: titleText,
    column: baseColumn + hashStart,
    textColumn: baseColumn + index
  };
}

function toHeading(parsed, lineIndex, sourceType, wholeLine) {
  return {
    id: `h-${lineIndex}-${parsed.column}`,
    level: parsed.level,
    text: parsed.text,
    line: lineIndex + 1,
    column: parsed.column,
    textColumn: parsed.textColumn,
    wholeLine,
    sourceType
  };
}

function extractMarkdownHeadings(lines) {
  const headings = [];
  let inCodeBlock = false;
  lines.forEach((line, lineIndex) => {
    const trimmed = line.trimStart();
    if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) {
      inCodeBlock = !inCodeBlock;
      return;
    }
    if (inCodeBlock) {
      return;
    }
    const parsed = parseHeadingSegment(line, 0);
    if (parsed) {
      headings.push(toHeading(parsed, lineIndex, 'markdown', true));
    }
  });
  return headings;
}

function findTrailingComment(line, fromColumn) {
  let openQuote = '';
  for (let column = fromColumn; column < line.length; column++) {
    const character = line[column];
    if (openQuote) {
      if (character === '\\') {
        column++;
      } else if (character === openQuote) {
        openQuote = '';
      }
      continue;
    }
    if (STRING_QUOTES.includes(character)) {
      openQuote = character;
      continue;
    }
    const previous = line[column - 1];
    const blockPair = TRAILING_BLOCK_COMMENT_PAIRS.find(pair => line.startsWith(pair.start, column));
    if (blockPair && BLOCK_COMMENT_LEADERS.includes(previous)) {
      return { column, blockPair };
    }
    const prefix = LINE_COMMENT_PREFIXES.find(candidate => line.startsWith(candidate, column));
    if (prefix && (prefix === '//' || isBlank(previous))) {
      const bodyColumn = column + prefix.length;
      const parsed = parseHeadingSegment(line.slice(bodyColumn), bodyColumn);
      if (parsed) {
        return { column, parsed };
      }
    }
  }
  return null;
}

function extractCommentHeadings(lines) {
  const headings = [];
  let blockEnd = '';

  const pushParsed = (parsed, lineIndex, wholeLine) => {
    if (parsed) {
      headings.push(toHeading(parsed, lineIndex, 'comment', wholeLine));
    }
  };

  const readBlockBody = (line, lineIndex, bodyColumn, skipDecoration, opensLine = false) => {
    const endColumn = line.indexOf(blockEnd, bodyColumn);
    const wholeLine = opensLine && (endColumn === -1 || line.slice(endColumn + blockEnd.length).trim() === '');
    const body = endColumn === -1 ? line.slice(bodyColumn) : line.slice(bodyColumn, endColumn);
    let offset = 0;
    while (skipDecoration && offset < body.length && (body[offset] === '*' || isBlank(body[offset]))) {
      offset++;
    }
    pushParsed(parseHeadingSegment(body.slice(offset), bodyColumn + offset), lineIndex, wholeLine);
    if (endColumn === -1) {
      return line.length;
    }
    const resumeColumn = endColumn + blockEnd.length;
    blockEnd = '';
    return resumeColumn;
  };

  lines.forEach((line, lineIndex) => {
    let column = 0;
    while (column < line.length && isBlank(line[column])) {
      column++;
    }
    if (column >= line.length) {
      return;
    }

    if (blockEnd) {
      column = readBlockBody(line, lineIndex, column, true);
    } else {
      const prefix = LINE_COMMENT_PREFIXES.find(candidate => line.startsWith(candidate, column));
      if (prefix) {
        const bodyColumn = column + prefix.length;
        pushParsed(parseHeadingSegment(line.slice(bodyColumn), bodyColumn), lineIndex, true);
        return;
      }
      const blockPair = BLOCK_COMMENT_PAIRS.find(pair => line.startsWith(pair.start, column));
      if (blockPair) {
        blockEnd = blockPair.end;
        column = readBlockBody(line, lineIndex, column + blockPair.start.length, false, true);
      }
    }

    while (column < line.length) {
      const comment = findTrailingComment(line, column);
      if (!comment) {
        return;
      }
      if (comment.parsed) {
        pushParsed(comment.parsed, lineIndex, false);
        return;
      }
      blockEnd = comment.blockPair.end;
      column = readBlockBody(line, lineIndex, comment.column + comment.blockPair.start.length, false);
    }
  });

  return headings;
}

export function extractHeadings(sourceCode, fileName = '') {
  const extension = fileName.split('.').pop()?.toLowerCase() || '';
  const lines = sourceCode.split('\n').map(line => (line.endsWith('\r') ? line.slice(0, -1) : line));
  return MARKDOWN_EXTENSIONS.includes(extension) ? extractMarkdownHeadings(lines) : extractCommentHeadings(lines);
}

function countDescendants(nodes, counts) {
  for (const node of nodes) {
    countDescendants(node.children, counts);
    node.direct = counts ? Number(counts[node.heading.line] ?? 0) : node.children.length;
    node.total = node.children.reduce((sum, child) => sum + child.total, node.direct);
  }
}

export function buildTree(headings, counts = null) {
  const roots = [];
  const ancestors = [{ children: roots, level: 0 }];
  headings.forEach((heading, index) => {
    const node = { heading, children: [], index, direct: 0, total: 0 };
    while (ancestors.length > 1 && ancestors[ancestors.length - 1].level >= heading.level) {
      ancestors.pop();
    }
    ancestors[ancestors.length - 1].children.push(node);
    ancestors.push({ children: node.children, level: heading.level });
  });
  countDescendants(roots, counts);
  return roots;
}

export function filterTree(nodes, keyword) {
  if (!keyword) {
    return nodes;
  }
  const lowerKeyword = keyword.toLowerCase();
  const keepMatches = list => list.flatMap(node => {
    const children = keepMatches(node.children);
    const isMatch = node.heading.text.toLowerCase().includes(lowerKeyword);
    return isMatch || children.length > 0 ? [{ ...node, children }] : [];
  });
  return keepMatches(nodes);
}

export function formatOutlineAsText(headings) {
  return headings.map(heading => `${'  '.repeat(Math.max(0, heading.level - 1))}- ${heading.text}\n`).join('');
}
