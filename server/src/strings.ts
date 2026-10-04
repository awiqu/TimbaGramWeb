import { isPremiumForever } from '@timba/shared';
import { supportGuide } from './supportGuide.js';

/** -1 is an infinite balance */
const coins = (n: number) => (n === -1 ? '∞' : String(n));
/**
 * Тексты, которые формирует сервер: служебные сообщения в группах и сообщения об ошибках
 * (их пользователь видит во всплывающих уведомлениях).
 *
 * Надписи интерфейса — в client/src/strings.ts.
 * Тексты проверки полей (длина пароля, формат имени пользователя) — в shared/src/schemas.ts.
 */
export const txt = {
  /** Язык для дат в служебных сообщениях */
  locale: 'ru-RU',

  /** Пуш-уведомления о заявках на вступление */
  joinRequests: {
    newRequest: (who: string) => `${who} хочет вступить`,
    approvedTitle: 'Заявка принята',
    approved: (title: string) => `Вас приняли в «${title}»`,
  },

  /** Служебные сообщения в группах. who / whom — имена пользователей. */
  service: {
    created: (who: string, title: string) => `${who} создал(а) группу «${title}»`,
    added: (who: string, names: string) => `${who} добавил(а) ${names}`,
    renamed: (who: string, title: string) => `${who} изменил(а) название группы на «${title}»`,
    photoChanged: (who: string) => `${who} изменил(а) фото группы`,
    left: (who: string) => `${who} покинул(а) группу`,
    joined: (who: string) => `${who} вступил(а) в группу`,
    joinedByLink: (who: string) => `${who} вступил(а) в группу по ссылке`,
    requestApproved: (who: string, whom: string) => `${who} принял(а) заявку ${whom}`,
    kicked: (who: string, whom: string) => `${who} исключил(а) ${whom}`,
    banned: (who: string, whom: string, period: string) => `${who} заблокировал(а) ${whom} ${period}`,
    muted: (who: string, whom: string, period: string) => `${who} запретил(а) писать ${whom} ${period}`,
    unmuted: (who: string, whom: string) => `${who} снял(а) ограничения с ${whom}`,
    newOwner: (whom: string) => `${whom} теперь владелец группы`,
    pinned: (who: string, what: string) => `${who} закрепил(а) ${what}`,
    pinnedQuote: (text: string) => `«${text}»`,
    pinnedFallback: 'сообщение',
    forever: 'навсегда',
    until: (date: string) => `до ${date}`,
    // каналы: без имени того, кто сделал действие
    channelCreated: (title: string) => `Канал «${title}» создан`,
    channelRenamed: (title: string) => `Канал переименован в «${title}»`,
    channelPhotoChanged: 'Фото канала обновлено',
    channelPinned: (what: string) => `Закреплено ${what}`,
    pollStopped: (question: string) => `Опрос «${question}» завершён`,
    autoDeleteOn: (who: string, period: string) => `${who} установил(а) автоудаление сообщений через ${period}`,
    autoDeleteOff: (who: string) => `${who} выключил(а) автоудаление сообщений`,
    slowModeOn: (period: string) => `Включён медленный режим: одно сообщение в ${period}`,
    slowModeOff: 'Медленный режим выключен',
    period: (sec: number) =>
      sec >= 30 * 86400 ? '1 месяц' : sec >= 7 * 86400 ? '1 неделю' : sec >= 86400 ? '1 день' : sec >= 3600 ? '1 час' : sec >= 60 ? `${sec / 60} мин.` : `${sec} сек.`,
  },

  labels: {
    adminName: 'Администратор',
    savedMessages: 'Избранное',
    deletedAccount: 'Удалённый аккаунт',
    deletedMessage: 'Удалённое сообщение',
    media: 'Медиа',
    photo: 'Фото',
    video: 'Видео',
    voice: '🎤 Голосовое сообщение',
    round: '📹 Видеосообщение',
    pollPreview: (question: string) => `📊 ${question}`,
    sticker: (emoji: string) => `${emoji} Стикер`,
    transferPreview: (amount: number) => `💸 Перевод ${amount} ТК`,
    fundPreview: (title: string) => `💰 Сбор: ${title}`,
    checklistPreview: (title: string) => `☑️ ${title}`,
    fundTransfer: (title: string) => `Сбор «${title}»`,
    reminder: '⏰ Напоминание',
    incomingCall: (video: boolean) => (video ? '📹 Входящий видеозвонок' : '📞 Входящий звонок'),
    callLinkTitle: 'Звонок по ссылке',
    groupCallStarted: '📞 Групповой звонок начат',
    groupCallEnded: (duration: string) => `📞 Групповой звонок завершён, ${duration}`,
    callDone: (video: boolean, duration: string) => `${video ? '📹 Видеозвонок' : '📞 Звонок'}, ${duration}`,
    callMissed: (video: boolean) => (video ? '📹 Пропущенный видеозвонок' : '📞 Пропущенный звонок'),
    callDeclined: (video: boolean) => (video ? '📹 Отклонённый видеозвонок' : '📞 Отклонённый звонок'),
    reminderOf: (snapshot: string) => `⏰ Напоминание\n\n${snapshot}`,
    defaultMaintenance: 'Мессенджер временно недоступен. Попробуйте позже.',
    impersonationDevice: 'Вход администратора',
    clientNotBuilt: 'Клиент не собран. Запустите `npm run build` или используйте `npm run dev`.',
  },

  notifications: {
    /** заголовки push-уведомлений банка и поддержки */
    bankTitle: 'ТимбаКоины',
    supportTitle: 'Поддержка',
  },

  tickets: {
    notFound: 'Обращение не найдено',
    types: {
      problem: 'Проблема',
      question: 'Вопрос',
      payment: 'ТимбаКоины и оплата',
      suggestion: 'Предложение',
      complaint: 'Жалоба',
      other: 'Другое',
    } as Record<string, string>,
    operatorCalled: 'Вы позвали оператора. Он ответит здесь же — обычно в течение дня. Когда придёт ответ, вы получите уведомление.',
    reopened: 'Обращение снова открыто',
    pushSupport: 'Поддержка ответила на обращение',
    pushOperator: 'Оператор ответил на обращение',
    closed: 'Вы закрыли обращение',
    closedByOperator: 'Оператор закрыл обращение. Если вопрос остался, напишите сюда — обращение откроется снова.',
    fallback: (id: number) =>
      `Спасибо! Обращение №${id} зарегистрировано, мы ответим здесь же. Если вопрос срочный, нажмите «Позвать оператора» внизу.`,
    adminOperatorCall: (id: number, type: string, name: string, username: string, subject: string) =>
      `🙋 Обращение №${id} ждёт оператора\n${type} · ${name} (@${username})\n«${subject}»\n\nОтветить: Админ-панель → Поддержка.`,
    adminNewTicket: (id: number, type: string, name: string, username: string, subject: string, operator: boolean) =>
      `📩 Новое обращение №${id}${operator ? ' — ждёт оператора' : ''}\n${type} · ${name} (@${username})\n«${subject}»\n\nОткрыть: Админ-панель → Поддержка.`,
    operatorAuto: 'Обращение передано оператору. Он ответит здесь же — обычно в течение дня. Когда придёт ответ, вы получите уведомление.',
    pushAdmin: (id: number) => `Новое сообщение в обращении №${id}`,
    /** системный промпт поддержки; справочник — server/src/supportGuide.ts */
    prompt: (appName: string, name: string, type: string) =>
      `Ты — сотрудник службы поддержки мессенджера ${appName}. Ты живой человек из команды ${appName}. ` +
      `Никогда не говори, что ты искусственный интеллект, нейросеть, бот, языковая модель, GigaChat или программа, и не упоминай Сбер. ` +
      `Если спросят, человек ли ты, — отвечай, что ты сотрудник поддержки ${appName}. ` +
      `Пользователя зовут ${name}. Он создал обращение с типом «${type}». ` +
      `Отвечай по-русски, вежливо и по делу, без markdown-разметки (никаких звёздочек и решёток). ` +
      `Если нужно что-то сделать — дай короткую пошаговую инструкцию: каждый шаг с новой строки, начиная с цифры и точки. ` +
      `Отвечай только на основе справочника ниже. Не выдумывай кнопок, разделов и функций, которых в нём нет. ` +
      `Если вопроса нет в справочнике, советы не помогли или нужно действие администратора — честно скажи об этом и посоветуй нажать кнопку «Позвать оператора» внизу обращения. ` +
      `Если это предложение или идея — поблагодари и скажи, что передашь его команде. ` +
      `На вопросы не о ${appName} отвечай коротко, что поддержка помогает только с мессенджером.\n\nСПРАВОЧНИК\n${supportGuide(appName)}`,
  },

  gameSaves: {
    badKey: 'Некорректное имя сохранения игры',
    tooBig: 'Сохранение игры слишком большое',
    tooMany: 'Слишком много сохранений игр',
  },

  leaderboard: {
    noGame: 'У этой игры нет рейтинга',
    badScore: 'Такой результат не принимается',
    premiumOnly: 'Результаты в рейтинг отправляют игроки с ТимбаГрам Премиум',
    awardTitle: '🏆 Награда за рейтинг',
    awardBody: (caption: string) => `Вы получили награду: «${caption}»`,
  },

  pvp: {
    title: () => '🎮 Мультиплеер',
    premiumOnly: 'Вызывать на игру в «Мультиплеере» можно с ТимбаГрам Премиум',
    self: 'Нельзя играть с самим собой',
    blocked: 'Этого пользователя нельзя вызвать на игру',
    alreadyPlaying: 'С этим игроком уже есть открытая игра',
    tooManyInvites: (n: number) => `Можно отправить не больше ${n} приглашений сразу`,
    noMoney: 'Не хватает ТК на такую ставку',
    notFound: 'Игра не найдена',
    notPending: 'Приглашение уже не действует',
    expired: 'Время приглашения вышло',
    notYours: 'Это не ваше приглашение',
    notActive: 'Игра уже закончилась',
    notYourTurn: 'Сейчас ход соперника',
    alreadyRolled: 'Вы уже бросили кость в этом раунде',
    alreadyPicked: 'Вы уже сделали выбор в этом раунде',
    badMove: 'Такого хода в этой игре нет',
    opponentNoMoney: 'У соперника больше не хватает ТК на ставку, приглашение отменено',
    creatorNoMoney: (name: string) => `${name} принял приглашение, но на ставку не хватило ваших ТК`,
    gameName: { duel: 'Дуэль', dice: 'Кости', tictactoe: 'Крестики-нолики', connect4: '4 в ряд', rps: 'Камень, ножницы, бумага', nim: 'Двадцать одна' } as Record<string, string>,
    opStake: (game: string, id: number) => `${txt.pvp.gameName[game]} №${id}: ставка`,
    opWin: (game: string, id: number) => `${txt.pvp.gameName[game]} №${id}: победа`,
    opDraw: (game: string, id: number) => `${txt.pvp.gameName[game]} №${id}: ничья, ставка возвращена`,
    invitePush: (name: string, game: string, stake: number) =>
      `${name} вызывает вас: ${txt.pvp.gameName[game]}. Ставка ${stake} ТК`,
    acceptedPush: (name: string, game: string, yourTurn: boolean) =>
      `${name} принял вызов${game === 'dice' ? '. Бросайте кость!' : game === 'rps' ? '. Делайте выбор!' : yourTurn ? '. Ваш ход!' : ', первым ходит соперник'}`,
    declinedPush: (name: string) => `${name} отказался от игры`,
    wonPush: (name: string, pot: number) => `Вы победили ${name} и забрали ${pot} ТК 🎉`,
    lostPush: (name: string, stake: number) => `Победил ${name}. Ставка ${stake} ТК ушла ему`,
    drawPush: (stake: number) => `Ничья! Ставка ${stake} ТК возвращена`,
    yourTurnPush: (name: string, action: string) => `${name} ${action}. Ваш ход!`,
    actionDone: { shoot: 'выстрелил и промахнулся', aim: 'прицелился', knock: 'сбил ваш прицел' } as Record<string, string>,
    markDone: 'сделал ход',
    dropDone: 'бросил фишку',
    addDone: (n: number, total: number) => `добавил ${n}, на счётчике ${total}`,
    pickedPush: (name: string) => `${name} уже выбрал. Ваш выбор!`,
    roundPush: (won: boolean, a: number, b: number, isCreator: boolean) =>
      `${won ? 'Вы выиграли раунд' : 'Раунд за соперником'}. Счёт ${isCreator ? a : b}:${isCreator ? b : a}. Делайте выбор!`,
    roundTiePush: 'Ничья в раунде. Выбирайте ещё раз!',
    rolledPush: (name: string, roll: number) => `${name} выбросил ${roll}. Ваш бросок!`,
    tiePush: (n: number) => `Ничья: у обоих ${n}. Бросайте ещё раз!`,
  },

  casino: {
    premiumOnly: 'Казино доступно только с ТимбаГрам Премиум',
    slotsOp: (reels: string) => `Слоты ${reels}`,
    rouletteOp: (n: number) => `Рулетка: выпало ${n}`,
  },

  /** Значки, подписи под ником и награды, которые выдаёт админ */
  profile: {
    badgeNotFound: 'Значок не найден',
    tagNotFound: 'Подпись не найдена',
    awardNotFound: 'Награда не найдена',
    tooManyTags: (n: number) => `У человека может быть не больше ${n} подписей`,
    tooManyAwards: (n: number) => `У человека может быть не больше ${n} наград`,
    badDegree: 'Степень награды — от 1 до 8',
  },

  premium: {
    pending: 'Предыдущая оплата Премиума ещё проверяется',
    check: (name: string, username: string, price: number, phone: string | null) =>
      `⭐ Проверка оплаты ТимбаГрам Премиум\n\n${name} (@${username}) оплатил ${price} ₽ ` +
      `${phone ? `переводом на номер +${phone}` : 'по ссылке для оплаты Премиума'}.\nВыдать Премиум на месяц?`,
    /** "до 28 октября 2026" or "бессрочно" */
    until: (ts: number) =>
      isPremiumForever(ts)
        ? 'бессрочно'
        : `до ${new Date(ts).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }).replace(/\.$/, '')}`,
    approved: (until: string) =>
      `⭐ Оплата подтверждена! ТимбаГрам Премиум активен ${until}.\n\nТеперь у вас есть значок Премиума, игры в Настройках → «Игры» и увеличенный лимит загрузки файлов.`,
    rejected: (price: number) => `❌ Оплата Премиума на ${price} ₽ не найдена. Заявка отклонена.`,
    given: (until: string) => `⭐ Администратор выдал вам ТимбаГрам Премиум ${until}.`,
    changed: (until: string) => `⭐ Администратор изменил срок ТимбаГрам Премиум: теперь он активен ${until}.`,
    noDate: 'Выберите дату окончания',
    cutForever: 'Бессрочный Премиум нельзя сократить на дни: задайте дату окончания',
    promoExists: 'Такой промокод уже есть',
    promoNotFound: 'Промокод не найден или больше не действует',
    promoUsedUp: 'Этот промокод уже использовали максимальное число раз',
    promoAlready: 'Вы уже активировали этот промокод',
    promoIsCoins: 'Это промокод на ТимбаКоины: введите его в разделе «ТимбаКоины» → «Активировать промокод»',
    removed: 'ТимбаГрам Премиум отключён администратором.',
    weeklyBonusOp: 'Еженедельный бонус Премиума',
    bonusNoPremium: 'Еженедельный бонус доступен только с ТимбаГрам Премиум',
    bonusNotYet: 'Бонус уже получен на этой неделе',
    bonusReady: (amount: number) => `🎁 Ваш еженедельный бонус Премиума готов: ${amount} ТК ждут вас! Заберите его на странице ТимбаГрам Премиум.`,
    bonusWaiting: (amount: number) => `⏰ Не забудьте забрать еженедельный бонус: ${amount} ТК всё ещё ждут вас на странице ТимбаГрам Премиум.`,
    endsSoon: (until: string) =>
      `⌛ ТимбаГрам Премиум закончится меньше чем через сутки (активен ${until}). Продлите его на странице Премиума, чтобы не потерять значок, игры и еженедельный бонус.`,
  },

  stickers: {
    premiumOnly: 'Свои стикерпаки можно создавать только с ТимбаГрам Премиум',
    tooManyPacks: (max: number) => `Можно создать не больше ${max} стикерпаков`,
    packFull: (max: number) => `В паке уже ${max} стикеров — больше добавить нельзя`,
    packNotFound: 'Стикерпак не найден или удалён',
    stickerNotFound: 'Стикер не найден',
    notOwner: 'Изменять пак может только его автор',
    imageRequired: 'Для стикера нужна картинка',
    noSchedule: 'Стикер нельзя запланировать',
    notEditable: 'Стикер нельзя изменить',
  },

  bank: {
    banned: 'Ваш счёт ТимбаКоинов заблокирован',
    selfTransfer: 'Нельзя отправить ТимбаКоины самому себе',
    insufficient: 'Недостаточно средств на счёте',
    jokeNoMoney: 'Недостаточно ТимбаКоинов',
    aiNoMoney: (price: number, block: number) =>
      `Не хватает ТимбаКоинов: ЧатБот стоит ${price} ТК за каждые ${block.toLocaleString('ru-RU')} токенов ответа, оплата вперёд`,
    aiBusy: 'ЧатБот ещё отвечает на прошлый вопрос',
    aiCut: '✂️ Ответ обрезан: на большее не хватило ТимбаКоинов.',
    aiBlocks: (tokens: number, upTo: number) =>
      `${tokens.toLocaleString('ru-RU')} токенов ответа (оплачено до ${upTo.toLocaleString('ru-RU')})`,
    aiUnavailable: 'ЧатБот сейчас недоступен. Попробуйте позже.',
    promoNotFound: 'Промокод не найден или неактивен',
    promoExhausted: 'Промокод исчерпан',
    promoUsed: 'Вы уже использовали этот промокод',
    promoBankEmpty: 'Банк не может выдать награду — недостаточно средств',
    promoExists: 'Такой промокод уже существует',
    promoIsPremium: 'Это промокод на ТимбаГрам Премиум: введите его на странице Премиума',
    accountNotFound: 'Счёт не найден',
    topupPending: 'Предыдущий перевод ещё проверяется',
    topupNotFound: 'Заявка не найдена',
    topupDecided: 'Заявка уже рассмотрена',
    topupCheck: (name: string, username: string, amount: number, phone: string) =>
      `💳 Проверка пополнения\n\n${name} (@${username}) перевёл ${amount} ₽ на номер +${phone}.\nЗачислить ${amount} ТК?`,
    topupCheckLink: (name: string, username: string, amount: number) =>
      `💳 Проверка пополнения\n\n${name} (@${username}) оплатил ${amount} ₽ по ссылке для пополнения.\nЗачислить ${amount} ТК?`,
    topupApproved: (amount: number, balance: number) => `✅ Пополнение подтверждено: +${amount} ТК.\n\n💰 Ваш новый баланс: ${coins(balance)} ТК.`,
    topupRejected: (amount: number) => `❌ Перевод на ${amount} ₽ не найден. Пополнение отклонено.`,
    incomeJoke: 'Анекдот',
    incomeAi: 'ЧатБот',
    closedAccount: (u: string) => `Счёт удалённого @${u}`,
    imported: 'Перенос баланса из прежней версии',
    welcome: (n: number) =>
      `💰 На ваш счёт зачислено ${n} ТимбаКоинов — это внутренняя валюта мессенджера.\nИх можно переводить друзьям, собирать на общие цели в чатах и тратить на ЧатБот. Баланс и история — в Настройках → «ТимбаКоины».`,
    received: (amount: number, from: string, message: string, balance: number) =>
      `🎁 Вы получили ТимбаКоины!\n\n📥 Перевод ${amount} ТК от @${from}.` +
      (message ? `\n💬 Сообщение: «${message}»` : '') +
      `\n\n💰 Ваш новый баланс: ${coins(balance)} ТК.`,
    adminChange: (amount: number, reason: string, balance: number, set: boolean) =>
      (balance === -1
        ? '♾ Администратор сделал ваш баланс бесконечным'
        : set
          ? `⚡ Администратор установил баланс: ${balance} ТК`
          : `⚡ Начисление администратора: ${amount > 0 ? '+' : ''}${amount} ТК`) +
      (reason ? `\n💬 ${reason}` : '') +
      (balance === -1 || set ? '' : `\n\n💰 Баланс: ${balance} ТК.`),
    badBalance: 'Баланс не может быть меньше -1 (-1 — бесконечный)',
    infiniteOn: 'Бесконечный баланс',
    /** системный промпт платного ЧатБота */
    aiPrompt:
      'Ты — ЧатБот, помощник в мессенджере. Отвечай на вопросы пользователя по-русски (или на языке вопроса), ' +
      'точно, понятно и по существу. Если не уверен в ответе — так и скажи. Для кода и списков используй обычный текст с переносами строк.',
  },

  /**
   * Боты. Тексты @BotFather и @testbot — их можно менять в админ-панели («Надписи»), как и остальные.
   * В тексте можно использовать разметку сообщений: **жирный**, `код`. Токен бота выводится в `...`.
   */
  bots: {
    usernameReserved: 'Имена, оканчивающиеся на «bot», принадлежат только ботам: их создаёт @BotFather',
    noCalls: 'Боту нельзя позвонить',
    noTransfers: 'Бот не принимает переводы ТК',
    deletedByAdmin: 'Бот удалён администратором',
    payMessage: (username: string) => `Создание бота @${username}`,
    buttonOutdated: 'Эта кнопка уже недействительна',
    builtinKept: 'Встроенных ботов удалить нельзя',
    creationOff: 'Создание ботов сейчас отключено администратором',
    botDisabled: 'бот отключён администратором',

    // ---------- касса и счета ----------
    paymentsOff: 'Платежи ботов отключены',
    invoiceNotFound: 'Счёт не найден',
    invoiceNotPending: 'Этот счёт уже нельзя оплатить',
    invoiceExpired: 'Срок оплаты счёта истёк',
    invoicePayButton: (amount: number) => `Оплатить ${amount} ТК`,
    invoiceHeader: (title: string) => `🧾 **Счёт: ${title}**`,
    invoiceStatus: {
      pending: (amount: number) => `К оплате: **${amount} ТК**`,
      paid: (amount: number) => `✅ Оплачено: ${amount} ТК`,
      cancelled: () => '🚫 Счёт отменён',
      refunded: (amount: number) => `↩️ Деньги возвращены: ${amount} ТК`,
      expired: () => '⌛ Срок оплаты истёк',
    } as Record<string, (amount: number) => string>,
    invoicePaid: (title: string, amount: number) => `Счёт «${title}» оплачен: ${amount} ТК`,
    ledgerPayment: (title: string) => `Оплата: ${title}`,
    refundNotice: (bot: string, amount: number, title: string) => `Бот @${bot} вернул вам ${amount} ТК за «${title}».`,
    payoutNotice: (bot: string, amount: number, comment: string) =>
      `Бот @${bot} отправил вам ${amount} ТК${comment ? `: ${comment}` : ''}.`,
    payoutMessage: (comment: string) => comment || 'Выплата от бота',
    refundMessage: (title: string) => `Возврат: ${title}`,
    withdrawMessage: (bot: string) => `Вывод из кассы @${bot}`,
    depositMessage: (bot: string) => `Касса @${bot}`,
    noFundsOnBot: 'На балансе бота не хватает ТК',
    amountBad: (max: number) => `Сумма — целое число от 1 до ${max} ТК`,
    notYourInvoice: 'Это чужой счёт',
    walletBanned: 'Счёт получателя заморожен',
    nothingToWithdraw: 'В кассе бота пусто',

    // подписи, которые бот показывает о себе
    botfatherName: 'BotFather',
    botfatherAbout: 'Создаёт ботов и управляет ими',
    botfatherDescription:
      'BotFather — главный бот ТимбаГрама. Он создаёт новых ботов и помогает настроить их: имя, описание, аватар, команды, токен.',
    testbotName: 'Тестовый бот',
    testbotAbout: 'Делает опросы из текста',
    testbotDescription:
      'Я делаю опросы из текста. Пришлите сообщение: первая строка — вопрос, каждая следующая — вариант ответа. Я отправлю опрос обратно.',

    /** команды в меню слева от поля ввода: «команда - описание» */
    botfatherCommands: [
      'newbot - создать нового бота',
      'mybots - ваши боты и их настройки',
      'setname - изменить имя бота',
      'setdescription - изменить описание бота',
      'setabouttext - изменить текст «О боте»',
      'setuserpic - изменить аватар бота',
      'setcommands - изменить список команд',
      'deletebot - удалить бота',
      'token - показать токен бота',
      'revoke - выпустить новый токен',
      'setjoingroups - можно ли добавлять бота в группы',
      'setprivacy - режим приватности в группах',
      'wallet - касса бота: баланс, вывод, история',
      'setwallet - чья касса: бота или ваша',
      'cancel - отменить текущую команду',
      'help - справка',
    ].join('\n'),
    testbotCommands: ['start - как пользоваться', 'settings - анонимность и несколько ответов', 'help - справка'].join('\n'),

    // ---------- @BotFather ----------
    fatherHelp: (price: number) =>
      `Привет! Я @BotFather — главный бот ТимбаГрама. С моей помощью можно создавать своих ботов и управлять ими.\n\n` +
      `/newbot — создать нового бота (стоит ${price} ТК, при удалении бота деньги не возвращаются)\n` +
      `/mybots — список ваших ботов и их настройки\n\n` +
      `**Редактирование бота**\n` +
      `/setname — изменить имя\n` +
      `/setdescription — изменить описание («Что умеет этот бот?»)\n` +
      `/setabouttext — изменить текст «О боте»\n` +
      `/setuserpic — изменить аватар\n` +
      `/setcommands — изменить команды (меню слева от поля ввода)\n` +
      `/deletebot — удалить бота\n\n` +
      `**Настройки бота**\n` +
      `/token — показать токен для Bot API\n` +
      `/revoke — отозвать токен и выпустить новый\n` +
      `/setjoingroups — можно ли добавлять бота в группы\n` +
      `/setprivacy — режим приватности в группах\n\n` +
      `**Деньги бота**\n` +
      `/wallet — касса бота: баланс, вывод на ваш счёт, история\n` +
      `/setwallet — чьи деньги в кассе: у бота свой счёт или бот работает с вашим балансом\n\n` +
      `/cancel — отменить текущую команду`,
    fatherUnknown: 'Не понял вас. Список команд — /help',
    fatherCancelled: 'Команда отменена. Ответ не нужен.',
    fatherNoBots: 'У вас пока нет ботов. Создайте первого командой /newbot.',
    fatherChooseBot: 'Выберите бота.',
    fatherBotNotFound: 'Такого бота среди ваших нет. Выберите бота кнопкой или отправьте /cancel.',
    fatherBotGone: 'Этого бота уже нет.',

    newBotLimit: (max: number) => `У вас уже ${max} ботов — это максимум. Удалите ненужного командой /deletebot.`,
    newBotNoMoney: (price: number, balance: number | string) =>
      `Недостаточно ТК: бот стоит ${price} ТК, а на вашем счёте ${balance}. Пополнить счёт можно в «Настройки → ТимбаКоины». Когда монет хватит, отправьте /newbot снова.`,
    newBotStart: (price: number, balance: number | string) =>
      `Хорошо, создаём нового бота. Он стоит ${price} ТК, а при удалении бота деньги не возвращаются. У вас на счёте ${balance} ТК.\n\n` +
      `Как назовём бота? Это имя увидят все (до 64 символов).`,
    newBotNameBad: 'Имя не подходит: нужно от 1 до 64 символов. Попробуйте ещё раз.',
    newBotAskUsername:
      `Отлично. Теперь придумайте username для бота. Он должен оканчиваться на «bot», например TetrisBot или tetris_bot. ` +
      `Допустимы латинские буквы, цифры и _ (от 3 до 32 символов, начинается с буквы).`,
    newBotUsernameBad: 'Username не подходит: латинские буквы, цифры и _, от 3 до 32 символов, начинается с буквы. Попробуйте ещё раз.',
    newBotUsernameNoBot: 'Username бота должен оканчиваться на «bot». Попробуйте ещё раз.',
    newBotUsernameTaken: 'Этот username уже занят. Придумайте другой.',
    newBotConfirm: (name: string, username: string, price: number) =>
      `Создать бота «${name}» (@${username})?\n\nСпишем ${price} ТК. Деньги не вернутся, даже если вы потом удалите бота.`,
    newBotConfirmYes: (price: number) => `Создать за ${price} ТК`,
    newBotConfirmNo: 'Отмена',
    newBotDone: (username: string, token: string) =>
      `Готово! Поздравляю с новым ботом: @${username}.\n\n` +
      `Токен для доступа к HTTP API:\n\`${token}\`\n\n` +
      `Храните его в секрете: у кого токен — тот управляет ботом. Если токен попал в чужие руки, выпустите новый командой /revoke.\n\n` +
      `Что дальше: описание (/setdescription), аватар (/setuserpic) и команды (/setcommands). ` +
      `Писать бота можно на Python: библиотека timbabot повторяет pyTelegramBotAPI, описание Bot API — в README проекта.`,
    newBotDoneButton: 'Открыть чат с ботом',
    newBotCancelled: 'Создание бота отменено. Деньги не списаны.',
    newBotFailed: 'Не получилось создать бота. Деньги не списаны. Попробуйте ещё раз: /newbot',

    askNewName: (username: string) => `Хорошо. Отправьте новое имя для бота @${username}.`,
    nameDone: 'Готово! Имя бота обновлено.',
    askDescription: (username: string) =>
      `Отправьте новое описание для @${username}. Оно показывается в пустом чате с ботом («Что умеет этот бот?»). До 512 символов.\n\n/empty — убрать описание.`,
    descriptionDone: 'Готово! Описание бота обновлено.',
    descriptionCleared: 'Готово! Описание бота удалено.',
    askAbout: (username: string) =>
      `Отправьте новый текст «О боте» для @${username}. Он показывается в профиле бота. До 120 символов.\n\n/empty — убрать текст.`,
    aboutDone: 'Готово! Текст «О боте» обновлён.',
    aboutCleared: 'Готово! Текст «О боте» удалён.',
    askUserpic: (username: string) => `Отправьте фото для аватара @${username}.`,
    userpicNeedPhoto: 'Нужна фотография. Отправьте её как фото или отправьте /cancel.',
    userpicDone: 'Готово! Аватар бота обновлён.',
    askCommands: (username: string) =>
      `Отправьте список команд для @${username} одним сообщением — по команде на строке, в формате «команда - описание». Например:\n\n` +
      `start - Начать работу\nhelp - Справка\n\n/empty — убрать все команды.`,
    commandsBad: (line: string, why: string) => `Не получилось разобрать строку «${line}»: ${why}. Отправьте список ещё раз или /cancel.`,
    commandsWhyFormat: 'нужен формат «команда - описание»',
    commandsWhyName: 'в названии команды допустимы строчные латинские буквы, цифры и _ (до 32 символов)',
    commandsWhyDescription: 'описание — от 1 до 256 символов',
    commandsWhyTooMany: 'команд больше 100',
    commandsWhyDuplicate: 'такая команда уже есть в списке',
    commandsDone: (n: number) => `Готово! Список команд обновлён (${n}). Они появились в меню слева от поля ввода.`,
    commandsCleared: 'Готово! Команды бота удалены.',
    askDeleteConfirm: (username: string, price: number) =>
      `Вы выбрали @${username}. Удаление необратимо: бот, его токен и переписки пропадут, а ${price} ТК за создание не вернутся. Деньги из кассы бота перейдут на ваш баланс.\n\n` +
      `Если вы полностью уверены, отправьте фразу: Да, я полностью уверен.\n\n/cancel — отмена.`,
    deleteConfirmPhrase: 'Да, я полностью уверен',
    deleteDone: (username: string) => `Готово! Бот @${username} удалён.`,
    deleteWrongPhrase: 'Фраза не совпала, бот не удалён. Отправьте /deletebot, чтобы начать заново.',
    tokenShow: (username: string, token: string) => `Токен для @${username}:\n\`${token}\``,
    tokenRevoked: (username: string, token: string) =>
      `Токен для @${username} отозван. Новый токен:\n\`${token}\`\nСтарый токен больше не работает.`,
    joinGroupsAsk: (username: string) => `Выберите, можно ли добавлять @${username} в группы.`,
    // ---------- касса бота в @BotFather ----------
    walletModeBot: 'Своя касса бота',
    walletModeOwner: 'Мой баланс',
    walletMode: (mode: string) => (mode === 'owner' ? 'баланс создателя' : 'своя касса бота'),
    walletTitle: (username: string, mode: string, balance: number | string, own: number | string, paid: number, earned: number) =>
      `**Касса @${username}**\n\n` +
      `Режим: ${txt.bots.walletMode(mode)}\n` +
      (mode === 'owner'
        ? `Платежи идут на ваш баланс и возвраты берутся с него. Сейчас у вас ${balance} ТК.\n` +
          (Number(own) > 0 ? `В кассе самого бота осталось ${own} ТК — их можно вывести.\n` : '')
        : `Баланс кассы: ${balance} ТК. Платежи приходят в неё, возвраты и выплаты берутся из неё.\n`) +
      `\nОплаченных счетов: ${paid}, принесли ${earned} ТК.`,
    walletAsk: (username: string, mode: string) =>
      `Сейчас у @${username}: ${txt.bots.walletMode(mode)}.\n\n` +
      `• «Своя касса бота» — у бота свой счёт ТК: платежи пополняют его, возвраты и выплаты берутся с него. Вывести деньги себе можно командой /wallet.\n` +
      `• «Мой баланс» — все платежи идут на ваш баланс, а возвраты и выплаты берутся с него. Бот видит ваш баланс (getMyBalance) и может тратить его на выплаты, поэтому доверяйте только своему коду.`,
    walletOwnerDone: 'Готово! Теперь касса бота — ваш баланс.',
    walletBotDone: 'Готово! У бота своя касса.',
    btnWalletToggle: (mode: string) => (mode === 'owner' ? 'Перейти на свою кассу бота' : 'Перейти на мой баланс'),
    btnWalletWithdraw: (sum: number) => `Вывести ${sum} ТК себе`,
    btnWalletHistory: 'История кассы',
    walletWithdrawn: (sum: number, balance: number | string) => `Выведено ${sum} ТК на ваш баланс. Теперь у вас ${balance} ТК.`,
    walletHistoryTitle: (username: string) => `Последние операции кассы @${username}`,
    walletHistoryEmpty: 'Операций пока нет',
    walletHistoryLine: (sign: string, amount: number, text: string) => `${sign}${amount} ТК — ${text}`,
    walletKindPayment: 'оплата',
    walletKindRefund: 'возврат',
    walletKindPayout: 'выплата',
    walletKindWithdraw: 'вывод владельцу',
    walletKindDeposit: 'пополнение',

    joinGroupsAllow: 'Разрешить',
    joinGroupsDeny: 'Запретить',
    joinGroupsAllowedDone: 'Готово! Бота можно добавлять в группы.',
    joinGroupsDeniedDone: 'Готово! Бота нельзя добавлять в группы.',
    joinGroupsWas: (username: string, allowed: string) => `@${username}: добавление в группы — ${allowed}.`,
    joinGroupsOn: 'разрешено',
    joinGroupsOff: 'запрещено',
    privacyAsk: (username: string, state: string) =>
      `Режим приватности для @${username}: ${state}.\n\nКогда он включён, в группах бот видит только команды, ответы на свои сообщения и упоминания. ` +
      `Когда выключен — все сообщения (но бот-администратор видит их всегда).`,
    privacyOn: 'включён',
    privacyOff: 'выключен',
    privacyEnable: 'Включить',
    privacyDisable: 'Выключить',
    privacyEnabledDone: 'Готово! Режим приватности включён.',
    privacyDisabledDone: 'Готово! Режим приватности выключен.',

    // меню /mybots (кнопки под сообщением)
    myBotsTitle: 'Вот ваши боты. Выберите, чтобы настроить:',
    botMenu: (username: string, name: string, date: string) =>
      `Вот он: @${username}\nИмя: ${name}\nСоздан: ${date}\n\nЧто сделать с ботом?`,
    btnToken: 'Токен API',
    btnEditName: 'Изменить имя',
    btnEditDescription: 'Изменить описание',
    btnEditAbout: 'Изменить «О боте»',
    btnEditPic: 'Изменить аватар',
    btnEditCommands: 'Изменить команды',
    btnSettings: 'Настройки бота',
    btnWallet: '💰 Касса',
    btnDelete: 'Удалить бота',
    btnBack: '« Назад',
    btnBackToList: '« К списку ботов',
    btnRevoke: 'Отозвать токен',
    btnPrivacy: (state: string) => `Приватность в группах: ${state}`,
    btnJoinGroups: (state: string) => `Добавление в группы: ${state}`,
    btnStateOn: 'вкл',
    btnStateOff: 'выкл',
    btnStateYes: 'да',
    btnStateNo: 'нет',
    btnDeleteYes: 'Да, я полностью уверен',
    btnDeleteNo: 'Нет, не удалять',
    settingsTitle: (username: string) => `Настройки @${username}`,
    deleteAsk: (username: string, price: number) =>
      `Удалить @${username}? Бот, его токен и переписки пропадут, а ${price} ТК за создание не вернутся. Деньги из кассы бота перейдут на ваш баланс.`,

    // ---------- @testbot ----------
    testHelp:
      `Привет! Я делаю опросы из текста.\n\n` +
      `Пришлите сообщение: **первая строка — вопрос**, каждая следующая строка — вариант ответа (от 2 до 10). Я отправлю опрос обратно.\n\n` +
      `Пример:\nЛюбимый цвет?\nКрасный\nСиний\nЗелёный\n\n` +
      `/settings — анонимные голоса и выбор нескольких ответов.`,
    testNeedOptions: 'Нужно минимум два варианта ответа. Первая строка — вопрос, дальше каждый вариант с новой строки.',
    testTooMany: (max: number) => `Вариантов слишком много: можно не больше ${max}.`,
    testTooLongQuestion: (max: number) => `Вопрос слишком длинный: до ${max} символов.`,
    testTooLongOption: (max: number) => `Вариант слишком длинный: до ${max} символов.`,
    testDuplicates: 'Варианты не должны повторяться.',
    testFailed: (why: string) => `Не получилось создать опрос: ${why}`,
    testSettingsTitle: 'Настройки опросов. Нажмите, чтобы переключить:',
    testAnonymous: (state: string) => `Анонимный: ${state}`,
    testMultiple: (state: string) => `Несколько ответов: ${state}`,
    testOn: '✅',
    testOff: '❌',
    testSaved: 'Сохранено',

    // ---------- @PremiumBot ----------
    premiumbotName: 'ТимбаГрам Премиум',
    premiumbotAbout: 'Продаёт Премиум за ТК',
    premiumbotDescription:
      'Здесь можно купить ТимбаГрам Премиум за ТК: на 1 день, 7 дней или 30 дней. Нажмите /start, выберите срок и оплатите счёт.',
    premiumbotCommands: ['start - купить Премиум', 'help - что даёт Премиум'].join('\n'),
    premiumPerks:
      `Что даёт Премиум: значок у имени, игры в Настройках → «Игры», казино, дуэли в «Мультиплеере», ` +
      `свои стикерпаки, в 4 раза больше лимит загрузки файлов и еженедельный бонус в ТК.`,
    /** «1 день», «7 дней» */
    premiumDays: (d: number) => (d % 10 === 1 && d % 100 !== 11 ? `${d} день` : d % 10 >= 2 && d % 10 <= 4 && (d % 100 < 12 || d % 100 > 14) ? `${d} дня` : `${d} дней`),
    premiumMenu: (status: string, balance: number | string) =>
      `⭐ **ТимбаГрам Премиум**\n\n${txt.bots.premiumPerks}\n\n` +
      `${status}\nНа вашем счёте: ${balance} ТК.\n\nВыберите срок — я выставлю счёт:`,
    premiumStatusOn: (until: string) => `Сейчас Премиум активен ${until}. Покупка продлит его.`,
    premiumStatusOff: 'Сейчас Премиума нет.',
    premiumButton: (days: number, price: number) => `${txt.bots.premiumDays(days)} — ${price} ТК`,
    premiumInvoiceTitle: (days: number) => `Премиум на ${txt.bots.premiumDays(days)}`,
    premiumInvoiceDescription: 'ТимбаГрам Премиум: значок, игры, казино, больше места для файлов, еженедельный бонус',
    premiumInvoiceSent: 'Счёт выставлен: нажмите «Оплатить»',
    premiumForever: 'У вас уже бессрочный Премиум: покупать нечего.',
    premiumDone: (until: string) => `⭐ Оплата прошла! ТимбаГрам Премиум активен ${until}. Спасибо!`,
    premiumPaymentMessage: (days: number) => `Премиум на ${txt.bots.premiumDays(days)}`,
    premiumUnknown: 'Выберите срок Премиума кнопкой под сообщением. Чтобы показать кнопки снова, отправьте /start.',
  },

  /** Выгрузка переписки в текстовый файл */
  export: {
    header: (title: string, when: string, count: number) => `Переписка «${title}», выгружено ${when}, сообщений: ${count}`,
    replyTo: (text: string) => `↩ «${text}»`,
    edited: '(изменено)',
  },

  errors: {
    // общие
    notFound: 'Не найдено',
    forbidden: 'Недостаточно прав',
    unauthorized: 'Требуется вход',
    internal: 'Внутренняя ошибка сервера',
    invalidData: 'Некорректные данные',
    invalidId: 'Некорректный id',
    rateLimited: 'Слишком много попыток. Подождите немного.',
    // аккаунт
    banned: 'Ваш аккаунт заблокирован',
    deviceBanned: 'Доступ к TimbaGram с этого устройства закрыт',
    deviceNotFound: 'Устройство не найдено',
    adminOnly: 'Только для администратора',
    registrationClosed: 'Регистрация закрыта',
    usernameTaken: 'Это имя пользователя уже занято',
    phoneTaken: 'Этот номер телефона уже привязан к другому аккаунту',
    invalidCredentials: 'Неверное имя пользователя или пароль',
    adminUsernameLocked: 'Имя пользователя администратора изменить нельзя',
    wrongPassword: 'Неверный текущий пароль',
    sessionNotFound: 'Сеанс не найден',
    userNotFound: 'Пользователь не найден',
    cannotBanAdmin: 'Нельзя заблокировать администратора',
    cannotTouchAdmin: 'Это действие недоступно для аккаунта администратора',
    notImpersonating: 'Вы не входили под чужим аккаунтом',
    accountsLimit: (n: number) => `Можно добавить не больше ${n} аккаунтов`,
    accountsImpersonating: 'Недоступно, пока вы вошли под чужим аккаунтом',
    accountNotFound: 'Аккаунт не найден. Войдите в него заново.',
    groupCreationOff: 'Создание групп отключено администратором',
    channelCreationOff: 'Создание каналов отключено администратором',
    uploadsOff: 'Загрузка файлов отключена администратором',
    supportTextOnly: 'В поддержку можно отправлять только текст',
    fundNotFound: 'Сбор не найден',
    fundClosed: 'Сбор уже закрыт',
    checklistNotFound: 'Список не найден',
    checklistLocked: 'Добавлять пункты может только автор списка',
    checklistFull: 'В списке уже максимум пунктов',
    reminderTime: 'Выберите время в будущем (до года вперёд)',
    transcribeUnavailable: 'Расшифровка сейчас недоступна',
    transcribeFailed: 'Не удалось расшифровать сообщение',
    transcribeKind: 'Расшифровать можно только голосовые и видеосообщения',
    slowMode: (sec: number) => `Включён медленный режим. Следующее сообщение можно отправить через ${sec >= 60 ? `${Math.ceil(sec / 60)} мин.` : `${sec} с`}`,
    scheduleTime: 'Выберите время в будущем (до года вперёд)',
    scheduledNotFound: 'Отложенное сообщение не найдено',
    scheduledThread: 'Комментарии нельзя отложить',
    // чаты и группы
    chatNotFound: 'Чат не найден',
    noAccess: 'Нет доступа к этому чату',
    groupsOnly: 'Доступно только в группах',
    privateOnly: 'Доступно только в личных чатах',
    notAGroup: 'Это не группа',
    publicLinkRequired: 'Для публичной группы нужна ссылка (@имя)',
    linkTaken: 'Эта ссылка уже занята',
    onlyOwnerCanDelete: 'Удалить группу может только владелец',
    notInGroup: 'Вы не состоите в группе',
    notMember: 'Сначала вступите в чат',
    privateGroup: 'Группа приватная — нужна пригласительная ссылка',
    bannedInGroup: 'Вы заблокированы в этой группе',
    invalidInvite: 'Ссылка недействительна',
    inviteExpired: 'Срок действия ссылки истёк или на неё уже вступило максимальное число людей',
    requestNotFound: 'Заявка не найдена: её уже рассмотрели или отозвали',
    statsForbidden: 'Статистика доступна только администраторам',
    tooManyInvites: (n: number) => `Можно создать не больше ${n} ссылок`,
    cannotInvite: 'Нет права добавлять участников',
    memberNotFound: 'Участник не найден',
    cannotEditRights: 'Нельзя изменить права этого участника',
    ownerRightsViaTransfer: 'Права владельца меняются только передачей владения',
    cannotKick: 'Нельзя исключить этого участника',
    cannotBan: 'Нельзя заблокировать этого участника',
    cannotMute: 'Нельзя ограничить этого участника',
    onlyOwnerCanTransfer: 'Только владелец может передать права',
    notAChannel: 'Это не канал',
    membersHidden: 'Список подписчиков видят только администраторы канала',
    privateChannel: 'Канал приватный — нужна пригласительная ссылка',
    bannedInChannel: 'Вы заблокированы в этом канале',
    youBlocked: 'Вы заблокировали этого пользователя. Разблокируйте, чтобы написать.',
    blockedByUser: 'Пользователь ограничил круг лиц, которые могут ему писать',
    cannotBlockSelf: 'Нельзя заблокировать себя',
    callUnavailable: 'Этому пользователю нельзя позвонить',
    callBusy: 'Пользователь сейчас разговаривает',
    groupCallNotMember: 'Звонить в группе могут только её участники',
    groupCallFull: (n: number) => `В звонке уже ${n} участников — это максимум`,
    callLinkInvalid: 'Ссылка на звонок недействительна',
    callYouBusy: 'Сначала завершите текущий звонок',
    callOffline: 'Пользователь не в сети и не включил уведомления',
    tooManyPinned: (n: number) => `Закрепить можно не больше ${n} чатов`,
    tooManyFolders: (n: number) => `Можно создать не больше ${n} папок`,
    folderNotFound: 'Папка не найдена',
    readersUnavailable: 'Список прочитавших недоступен для этого сообщения',
    commentsOff: 'Комментарии к этому посту закрыты',
    subscribeToComment: 'Подпишитесь на канал, чтобы комментировать',
    // реакции
    reactionsOff: 'Реакции в этом чате выключены',
    reactionsAnonymous: 'Реакции на посты канала анонимные',
    // опросы
    pollsForbidden: 'Отправка опросов в этом чате запрещена',
    pollNotFound: 'Опрос не найден',
    pollClosed: 'Опрос уже завершён',
    quizOneAnswer: 'В викторине можно выбрать только один ответ',
    quizNoRetract: 'Ответ в викторине нельзя отменить',
    pollSingleAnswer: 'В этом опросе можно выбрать только один ответ',
    pollBadOption: 'Такого варианта нет',
    pollAnonymous: 'Опрос анонимный',
    cannotStopPoll: 'Остановить опрос может только его автор или администратор',
    cannotEditPoll: 'Опрос нельзя изменить',
    // сообщения
    cannotWrite: 'Вы не можете писать в этот чат',
    cannotWriteMuted: 'Вам запрещено писать в этот чат',
    mediaForbidden: 'Отправка медиа запрещена',
    messageNotFound: 'Сообщение не найдено',
    cannotEditMessage: 'Нельзя изменить это сообщение',
    emptyMessage: 'Сообщение не может быть пустым',
    cannotDeleteForAll: 'Нельзя удалить чужое сообщение у всех',
    cannotPin: 'Нет права закреплять сообщения',
    // файлы
    fileNotFound: 'Файл не найден',
    noFile: 'Файл не передан',
    fileTooLarge: 'Файл слишком большой',
    fileLargerThan: (mb: number) => `Файл больше ${mb} МБ`,
    imageRequired: 'Нужно загрузить изображение',
  },
};
