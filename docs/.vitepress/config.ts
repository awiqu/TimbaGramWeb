import { defineConfig } from 'vitepress';

const guide = [
  {
    text: 'Начало',
    items: [
      { text: 'Быстрый старт', link: '/guide/getting-started' },
      { text: 'Установка как приложения', link: '/guide/install' },
      { text: 'Аккаунт и безопасность', link: '/guide/account' },
    ],
  },
  {
    text: 'Общение',
    items: [
      { text: 'Чаты и сообщения', link: '/guide/chats' },
      { text: 'Фото, видео и файлы', link: '/guide/media' },
      { text: 'Голосовые и кружки', link: '/guide/voice' },
      { text: 'Звонки', link: '/guide/calls' },
      { text: 'Группы и каналы', link: '/guide/groups' },
      { text: 'Опросы и чек-листы', link: '/guide/polls' },
      { text: 'Стикеры', link: '/guide/stickers' },
      { text: 'Папки и поиск', link: '/guide/folders' },
    ],
  },
  {
    text: 'Экономика и развлечения',
    items: [
      { text: 'ТимбаКоины', link: '/guide/coins' },
      { text: 'Премиум', link: '/guide/premium' },
      { text: 'Игры', link: '/guide/games' },
      { text: 'Казино', link: '/guide/casino' },
    ],
  },
  {
    text: 'Настройка',
    items: [
      { text: 'Оформление', link: '/guide/themes' },
      { text: 'Приватность', link: '/guide/privacy' },
      { text: 'Уведомления', link: '/guide/notifications' },
      { text: 'Поддержка', link: '/guide/support' },
    ],
  },
];

const bots = [
  {
    text: 'Введение',
    items: [
      { text: 'Что такое боты', link: '/bots/' },
      { text: 'Быстрый старт', link: '/bots/quickstart' },
      { text: 'Менеджер ботов', link: '/bots/manager' },
      { text: 'Встроенные боты', link: '/bots/builtin' },
    ],
  },
  {
    text: 'Библиотека timbabot',
    items: [
      { text: 'Установка и запуск', link: '/bots/library' },
      { text: 'Обработчики', link: '/bots/handlers' },
      { text: 'Отправка сообщений', link: '/bots/sending' },
      { text: 'Кнопки и клавиатуры', link: '/bots/keyboards' },
      { text: 'Состояния и диалоги', link: '/bots/states' },
      { text: 'Оплата в ТК', link: '/bots/payments' },
      { text: 'Группы и каналы', link: '/bots/groups' },
      { text: 'Асинхронный бот', link: '/bots/async' },
      { text: 'Примеры', link: '/bots/examples' },
    ],
  },
  {
    text: 'Bot API',
    items: [
      { text: 'Обзор', link: '/api/' },
      { text: 'Методы', link: '/api/methods' },
      { text: 'Обновления и вебхуки', link: '/api/updates' },
      { text: 'Форматирование текста', link: '/api/formatting' },
      { text: 'Ошибки и лимиты', link: '/api/errors' },
    ],
  },
];

export default defineConfig({
  lang: 'ru-RU',
  title: 'TimbaGram',
  titleTemplate: ':title — TimbaGram',
  description: 'Документация мессенджера TimbaGram и библиотеки timbabot для создания ботов.',
  base: '/site/',
  outDir: '../client/dist/site',
  cleanUrls: false,
  // lastUpdated would run git in the Docker build, which has no git (and no history)
  lastUpdated: false,
  head: [
    ['link', { rel: 'icon', type: 'image/svg+xml', href: '/site/logo.svg' }],
    ['meta', { name: 'theme-color', content: '#0f9d7e' }],
    ['meta', { property: 'og:title', content: 'TimbaGram — документация' }],
    ['meta', { property: 'og:image', content: '/api/icon/512' }],
  ],
  themeConfig: {
    logo: '/logo.svg',
    siteTitle: 'TimbaGram',
    nav: [
      { text: 'Руководство', link: '/guide/getting-started', activeMatch: '/guide/' },
      { text: 'Боты', link: '/bots/', activeMatch: '/bots/' },
      { text: 'Bot API', link: '/api/', activeMatch: '/api/' },
      { text: 'Что нового', link: '/changelog' },
      { text: 'FAQ', link: '/faq' },
      { text: 'Открыть приложение', link: '/', target: '_self' },
    ],
    sidebar: { '/guide/': guide, '/bots/': bots, '/api/': bots },
    socialLinks: [{ icon: 'github', link: 'https://github.com/awiqu/TimbaGramWeb' }],
    editLink: { pattern: 'https://github.com/awiqu/TimbaGramWeb/edit/main/docs/:path', text: 'Предложить правку' },
    search: {
      provider: 'local',
      options: {
        translations: {
          button: { buttonText: 'Поиск', buttonAriaLabel: 'Поиск' },
          modal: {
            displayDetails: 'Показать подробности',
            resetButtonTitle: 'Сбросить',
            backButtonTitle: 'Закрыть',
            noResultsText: 'Ничего не найдено по запросу',
            footer: { selectText: 'выбрать', navigateText: 'перейти', closeText: 'закрыть' },
          },
        },
      },
    },
    outline: { level: [2, 3], label: 'На этой странице' },
    docFooter: { prev: 'Назад', next: 'Дальше' },
    returnToTopLabel: 'Наверх',
    sidebarMenuLabel: 'Меню',
    darkModeSwitchLabel: 'Тема',
    lightModeSwitchTitle: 'Светлая тема',
    darkModeSwitchTitle: 'Тёмная тема',
    langMenuLabel: 'Язык',
    notFound: {
      title: 'Страница не найдена',
      quote: 'Возможно, раздел переехал. Попробуйте поиск или вернитесь на главную.',
      linkLabel: 'На главную',
      linkText: 'На главную',
      code: '404',
    },
    footer: {
      message: 'Новости — в канале @tg_news, вопросы — Настройки → Поддержка.',
      copyright: 'TimbaGram · timgram.ru',
    },
  },
});
