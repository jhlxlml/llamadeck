function parseHelp(text) {
  const options = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const header = line.match(/^\s*((?:--?[a-z][a-z0-9-]*\s*,?\s*)+)(.*)$/i);
    if (!header) continue;
    // Only alphabetic short flags are options. Numeric values such as -1 in
    // the description must not become aliases and hide the real value hint.
    const flags = [...header[1].matchAll(/--?[a-z][a-z0-9-]*/gi)].map(m => m[0]);
    const flag = flags.find(value => value.startsWith('--')) || flags[0];
    if (!flag || options.some(item => item.flag === flag)) continue;
    // A long option may be followed by aliases before its value hint, e.g.
    // "--temp, --temperature N". Read the tail after the final alias.
    const tail = header[2].trim();
    const valueMatch =
      tail.match(/^(?:=|\s+)(<[^>]+>|\[[^\]]+\]|[a-z0-9_.-]+(?:[,|][a-z0-9_<>.-]+)+|[A-Z][A-Z0-9_.-]*)/) ||
      tail.match(/^(<[^>]+>|\[[^\]]+\])/i) ||
      tail.match(/^([a-z0-9_.-]+(?:[,|][a-z0-9_<>.-]+)+)(?:\s|$)/i) ||
      tail.match(/^([A-Z][A-Z0-9_<>.-]*)\b/);
    const valueHint = valueMatch?.[1];
    const type = !valueHint ? 'boolean' : /\|/.test(valueHint) ? 'enum' : /^(?:N|NUMBER|COUNT|SIZE|INT|FLOAT)$/i.test(valueHint.replace(/[<>\[\]]/g, '')) ? 'number' : 'string';
    const rangeMatch = line.match(/(?:range|between|>=|<=|\[|\()[^\r\n]{0,80}/i);
    const defaultMatch = line.match(/(?:default|默认)\s*[:=]?\s*([\w.+-]+)/i);
    const description = tail.replace(valueMatch?.[0] || '', '').replace(/\s{2,}/g, ' ').trim() || line.trim();
    options.push({ flag, aliases: flags.filter(value => value !== flag), description, takesValue: Boolean(valueHint), valueHint, type, defaultValue: defaultMatch?.[1], range: rangeMatch?.[0]?.trim() });
  }
  return options.sort((a, b) => a.flag.localeCompare(b.flag));
}

module.exports = { parseHelp };
