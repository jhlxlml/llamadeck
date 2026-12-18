const { splitArguments, canonicalFlag } = require('./command-core.cjs');

function quoteForDisplay(value) {
  const text = String(value ?? '');
  return /[\s"^&|<>]/.test(text) ? `"${text.replaceAll('"', '\\"')}"` : text;
}

function findConflictingArgument(text, managedFlags) {
  const flags = new Set(managedFlags || []);
  return splitArguments(text).find(value => {
    const rawFlag = value.split('=', 1)[0];
    return flags.has(canonicalFlag(rawFlag));
  });
}

module.exports = { splitArguments, quoteForDisplay, findConflictingArgument };
