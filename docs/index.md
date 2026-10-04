---
layout: home
title: Документация
titleTemplate: TimbaGram

hero:
  name: TimbaGram
  text: Мессенджер для своих
  tagline: Чаты, группы и каналы, звонки, кружки, игры и своя валюта. Работает в браузере и ставится как приложение. Для разработчиков есть Bot API и Python-библиотека timbabot.
  image:
    src: /logo.svg
    alt: TimbaGram
  actions:
    - theme: brand
      text: Руководство
      link: /guide/getting-started
    - theme: alt
      text: Создать бота
      link: /bots/quickstart
    - theme: alt
      text: Открыть timgram.ru
      link: https://timgram.ru/

features:
  - title: Чаты и каналы
    details: Личные чаты, группы с ролями, каналы с комментариями, реакции, ответы свайпом, пересылка, закрепы, отложенная отправка, автоудаление.
    link: /guide/chats
    linkText: Про чаты
  - title: Звонки
    details: Аудио и видео один на один, групповые звонки до 10 человек, показ экрана.
    link: /guide/calls
    linkText: Про звонки
  - title: Фото, видео и кружки
    details: Просмотр жестами, свой видеоплеер, редактор фото, голосовые с расшифровкой и видеосообщения.
    link: /guide/media
    linkText: Про медиа
  - title: ТимбаКоины
    details: "Внутренняя валюта: переводы в чате, промокоды, оплата ботов, магазин Премиума."
    link: /guide/coins
    linkText: Про ТК
  - title: Игры и казино
    details: Тимба Серф, кликер, тетрис, змейка, Helix Jump, Paper.io, дуэли и кости на ТК, рейтинг месяца.
    link: /guide/games
    linkText: Про игры
  - title: Боты и Bot API
    details: API по образцу Telegram и библиотека timbabot, совместимая с pyTelegramBotAPI. Опросы, кнопки, счета в ТК, вебхуки.
    link: /bots/
    linkText: Про ботов
---

## С чего начать

| Вы хотите | Куда идти |
| --- | --- |
| Зарегистрироваться и разобраться с интерфейсом | [Быстрый старт](/guide/getting-started) |
| Поставить TimbaGram на телефон или компьютер | [Установка как приложения](/guide/install) |
| Написать бота за 5 минут | [Быстрый старт для ботов](/bots/quickstart) |
| Перенести бота из Telegram | [Библиотека timbabot](/bots/library) |
| Найти метод API | [Справочник методов](/api/methods) |
| Узнать, что изменилось | [Что нового](/changelog) |

## Из чего состоит проект

- **Приложение** на React: одно и то же на телефоне и компьютере (на ПК слева колонка с папками, контактами и звонками).
- **Сервер** на Node.js, Fastify и Socket.IO, данные в SQLite.
- **Bot API** по адресу `https://timgram.ru/bot<токен>/<метод>`, формат ответов как у Telegram.
- **timbabot** — Python-библиотека для ботов, лежит в каталоге `timbabot/` репозитория.

Исходный код: [github.com/awiqu/TimbaGramWeb](https://github.com/awiqu/TimbaGramWeb).
