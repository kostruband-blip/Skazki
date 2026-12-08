// Сохраняем остальное написание имени (например, McDonald), меняя только начальные буквы.
function formatChildName(name) {
  return name.trim().replace(/(^|[\s-])(\p{Ll})/gu, (_, separator, letter) => separator + letter.toUpperCase());
}

function capitalizeSentences(text) {
  return text.replace(/(^|[.!?…]\s+)([«“"(]*)(\p{Ll})/gmu,
    (_, boundary, opening, letter) => boundary + opening + letter.toUpperCase());
}

if (typeof module !== 'undefined') module.exports = {formatChildName, capitalizeSentences};
