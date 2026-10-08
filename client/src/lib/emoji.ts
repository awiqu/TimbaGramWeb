/** Emoji for the panel of the composer, by category; the recent ones are remembered on this device. */
export const EMOJI_GROUPS: { id: string; icon: string; list: string[] }[] = [
  {
    id: 'smileys',
    icon: '😀',
    list: '😀 😃 😄 😁 😆 😅 🤣 😂 🙂 🙃 😉 😊 😇 🥰 😍 🤩 😘 😗 😚 😙 😋 😛 😜 🤪 😝 🤑 🤗 🤭 🤫 🤔 🤐 🤨 😐 😑 😶 😏 😒 🙄 😬 🤥 😌 😔 😪 🤤 😴 😷 🤒 🤕 🤢 🤮 🤧 🥵 🥶 🥴 😵 🤯 🤠 🥳 😎 🤓 🧐 😕 😟 🙁 😮 😯 😲 😳 🥺 😦 😧 😨 😰 😥 😢 😭 😱 😖 😣 😞 😓 😩 😫 🥱 😤 😡 😠 🤬 😈 👿 💀 💩 🤡 👻 👽 🤖 😺 😸 😹 😻 😼 😽 🙀 😿 😾'.split(' '),
  },
  {
    id: 'people',
    icon: '👋',
    list: '👋 🤚 🖐️ ✋ 🖖 👌 🤌 🤏 ✌️ 🤞 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ 👍 👎 ✊ 👊 🤛 🤜 👏 🙌 👐 🤲 🤝 🙏 ✍️ 💪 👀 👁️ 👅 👄 💋 🧠 👶 👦 👧 🧑 👨 👩 🧓 👴 👵 🙋 🙅 🙆 🤷 🤦 💁 🙇 🧑‍💻 🧑‍🍳 🧑‍🎓 🕺 💃 🏃 🚶'.split(' '),
  },
  {
    id: 'hearts',
    icon: '❤️',
    list: '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 ❣️ 💕 💞 💓 💗 💖 💘 💝 💯 💢 💥 💫 💦 💨 💬 💭 💤 ✨ ⭐ 🌟 ⚡ 🔥 🎉 🎊 ✅ ❌ ❗ ❓ ⚠️ ♻️ 🆗 🆕 🔝 ➕ ➖ ✔️ 🔴 🟢 🔵'.split(' '),
  },
  {
    id: 'nature',
    icon: '🐶',
    list: '🐶 🐱 🐭 🐹 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🙈 🙉 🙊 🐔 🐧 🐦 🐤 🦆 🦅 🦉 🐺 🐗 🐴 🦄 🐝 🐛 🦋 🐌 🐞 🐢 🐍 🦖 🐙 🦀 🐠 🐬 🐳 🦈 🐊 🐘 🦒 🐪 🐕 🐈 🌵 🎄 🌲 🌳 🌴 🍀 🍁 🍂 🌷 🌹 🌺 🌸 🌼 🌻 🌞 🌝 🌚 🌙 ☀️ ⛅ ☁️ 🌧️ ⛈️ ❄️ ☃️ 🌈 🌊'.split(' '),
  },
  {
    id: 'food',
    icon: '🍕',
    list: '🍏 🍎 🍐 🍊 🍋 🍌 🍉 🍇 🍓 🫐 🍒 🍑 🥭 🍍 🥥 🥝 🍅 🥑 🍆 🥔 🥕 🌽 🌶️ 🥒 🥦 🍄 🥜 🍞 🥐 🥖 🧀 🥚 🍳 🥞 🥓 🍗 🍖 🌭 🍔 🍟 🍕 🥪 🌮 🌯 🥗 🍝 🍜 🍲 🍣 🍱 🥟 🍤 🍦 🍩 🍪 🎂 🍰 🧁 🍫 🍬 🍭 🍯 ☕ 🍵 🧃 🥤 🍺 🍻 🥂 🍷 🥃 🍸 🍾'.split(' '),
  },
  {
    id: 'things',
    icon: '⚽',
    list: '⚽ 🏀 🏈 ⚾ 🎾 🏐 🏓 🥊 ⛸️ 🎿 🏆 🥇 🥈 🥉 🎮 🎲 🧩 🎯 🎳 🎸 🎹 🎧 🎤 🎬 📷 📱 💻 ⌨️ 🖥️ 📺 ⏰ ⌛ 💡 🔦 📚 📝 ✏️ 📌 📎 ✂️ 🔒 🔑 🔨 🛠️ 💊 💉 🎁 🎈 🛒 💰 💵 💳 💎 ✉️ 📦 🏠 🏢 🚗 🚕 🚌 🚲 ✈️ 🚀 ⛵ 🚂 🗺️ 🏖️ 🏔️ 🇷🇺'.split(' '),
  },
];

const RECENT_KEY = 'recentEmoji';
const RECENT_MAX = 24;

export function recentEmoji(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as unknown;
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string').slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

export function rememberEmoji(e: string) {
  const list = [e, ...recentEmoji().filter((x) => x !== e)].slice(0, RECENT_MAX);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    /* private mode */
  }
}
