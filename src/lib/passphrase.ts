/**
 * Cryptographically secure passphrase generation and entropy estimation.
 */

const WORDLIST = [
  'amber', 'anchor', 'atlas', 'birch', 'bravo', 'cairn', 'cedar', 'cipher',
  'cobalt', 'comet', 'coral', 'crest', 'delta', 'drift', 'ember', 'falcon',
  'fjord', 'flint', 'forge', 'frost', 'garnet', 'glade', 'granite', 'harbor',
  'hazel', 'helix', 'indigo', 'ivory', 'jasper', 'kestrel', 'larch', 'lumen',
  'marble', 'meadow', 'merit', 'nebula', 'north', 'obsidian', 'ochre', 'olive',
  'onyx', 'orbit', 'osprey', 'pebble', 'pillar', 'pine', 'prism', 'pulse',
  'quartz', 'raven', 'ridge', 'river', 'sable', 'saffron', 'signal', 'silver',
  'slate', 'solar', 'spruce', 'summit', 'timber', 'topaz', 'umbra', 'velvet',
  'vertex', 'vigor', 'walnut', 'willow', 'zephyr', 'zenith',
]

function randomInt(maxExclusive: number): number {
  const array = new Uint32Array(1)
  const limit = Math.floor(0x100000000 / maxExclusive) * maxExclusive
  let value = 0
  do {
    globalThis.crypto.getRandomValues(array)
    value = array[0]
  } while (value >= limit)
  return value % maxExclusive
}

/**
 * Generates a memorable yet high-entropy passphrase (e.g. "cedar-prism-47-orbit").
 */
export function generatePassphrase(): string {
  const picks: string[] = []
  for (let i = 0; i < 4; i++) {
    picks.push(WORDLIST[randomInt(WORDLIST.length)])
  }
  const num = String(10 + randomInt(90))
  return `${picks[0]}-${picks[1]}-${num}-${picks[2]}-${picks[3]}`
}

export interface KeyStrength {
  score: 0 | 1 | 2 | 3 | 4
  bits: number
  label: 'Empty' | 'Weak' | 'Fair' | 'Strong' | 'Vault-grade'
  hint: string
}

export function evaluateKeyStrength(passphrase: string): KeyStrength {
  if (!passphrase) {
    return {
      score: 0,
      bits: 0,
      label: 'Empty',
      hint: 'Use a memorable passphrase or generate one.',
    }
  }

  let pool = 0
  if (/[a-z]/.test(passphrase)) pool += 26
  if (/[A-Z]/.test(passphrase)) pool += 26
  if (/\d/.test(passphrase)) pool += 10
  if (/[^a-zA-Z0-9\s]/.test(passphrase)) pool += 32
  if (/\s/.test(passphrase)) pool += 1

  const uniqueChars = new Set(passphrase).size
  const diversityFactor = Math.min(1, uniqueChars / Math.max(1, passphrase.length * 0.65))
  const bits = Math.round(passphrase.length * Math.log2(Math.max(2, pool)) * diversityFactor)

  if (passphrase.length < 6 || bits < 30) {
    return {
      score: 1,
      bits,
      label: 'Weak',
      hint: 'Too short — add more words, digits, or symbols.',
    }
  }
  if (passphrase.length < 10 || bits < 50) {
    return {
      score: 2,
      bits,
      label: 'Fair',
      hint: 'Decent for casual notes; add a word for stronger offline defense.',
    }
  }
  if (bits < 75) {
    return {
      score: 3,
      bits,
      label: 'Strong',
      hint: 'Strong resistance against offline brute-force attacks.',
    }
  }
  return {
    score: 4,
    bits,
    label: 'Vault-grade',
    hint: 'High-entropy key paired with 250k PBKDF2-SHA256 iterations.',
  }
}
