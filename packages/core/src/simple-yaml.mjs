function preprocessYaml(text) {
  return text
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((raw) => {
      const withoutComment = raw.replace(/\s+#.*$/, "");
      return {
        indent: withoutComment.match(/^ */)?.[0].length ?? 0,
        text: withoutComment.trim()
      };
    })
    .filter((line) => line.text.length > 0);
}

function parseScalar(value) {
  const trimmed = value.trim();
  if (trimmed === "[]") return [];
  if (trimmed === "{}") return {};
  if (trimmed === "null") return null;
  if (trimmed === "true") return true;
  if (trimmed === "false") return false;
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseKeyValue(text) {
  const colon = text.indexOf(":");
  if (colon === -1) {
    return [text, undefined];
  }
  const key = text.slice(0, colon).trim();
  const rest = text.slice(colon + 1).trim();
  return [key, rest.length === 0 ? undefined : parseScalar(rest)];
}

function parseBlock(lines, index, indent) {
  if (index >= lines.length) return [{}, index];
  const isArray = lines[index].indent === indent && lines[index].text.startsWith("- ");
  return isArray ? parseArray(lines, index, indent) : parseObject(lines, index, indent);
}

function parseObject(lines, index, indent) {
  const output = {};
  while (index < lines.length) {
    const line = lines[index];
    if (line.indent < indent) break;
    if (line.indent > indent) break;
    if (line.text.startsWith("- ")) break;

    const [key, value] = parseKeyValue(line.text);
    index += 1;
    if (value !== undefined) {
      output[key] = value;
      continue;
    }
    if (index < lines.length && lines[index].indent > indent) {
      const [child, next] = parseBlock(lines, index, lines[index].indent);
      output[key] = child;
      index = next;
    } else {
      output[key] = {};
    }
  }
  return [output, index];
}

function parseArray(lines, index, indent) {
  const output = [];
  while (index < lines.length) {
    const line = lines[index];
    if (line.indent !== indent || !line.text.startsWith("- ")) break;
    const rest = line.text.slice(2).trim();
    index += 1;

    if (rest.length === 0) {
      const [child, next] = parseBlock(lines, index, lines[index]?.indent ?? indent + 2);
      output.push(child);
      index = next;
      continue;
    }

    if (rest.includes(":")) {
      const [key, value] = parseKeyValue(rest);
      const item = {};
      item[key] = value === undefined ? {} : value;
      if (value === undefined && index < lines.length && lines[index].indent > indent) {
        const [child, next] = parseBlock(lines, index, lines[index].indent);
        item[key] = child;
        index = next;
      }
      while (index < lines.length && lines[index].indent > indent) {
        const [extra, next] = parseObject(lines, index, lines[index].indent);
        Object.assign(item, extra);
        index = next;
      }
      output.push(item);
      continue;
    }

    output.push(parseScalar(rest));
  }
  return [output, index];
}

export function parseYaml(text) {
  const lines = preprocessYaml(text);
  if (lines.length === 0) return {};
  const [result] = parseBlock(lines, 0, lines[0].indent);
  return result;
}

