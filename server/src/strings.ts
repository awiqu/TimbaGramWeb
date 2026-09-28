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

  /** Служебные сообщения в группах. who / whom — имена пользователей. */
  service: {
    created: (who: string, title: string) => `${who} создал(а) группу «${title}»`,
    added: (who: string, names: string) => `${who} добавил(а) ${names}`,
    renamed: (who: string, title: string) => `${who} изменил(а) название группы на «${title}»`,
    photoChanged: (who: string) => `${who} изменил(а) фото группы`,
    left: (who: string) => `${who} покинул(а) группу`,
    joined: (who: string) => `${who} вступил(а) в группу`,
    joinedByLink: (who: string) => `${who} вступил(а) в группу по ссылке`,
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

  bots: {
    /** фамилия и описание поддержки подставляют название мессенджера из админ-панели */
    support: {
      firstName: 'Поддержка',
      lastName: (appName: string) => appName,
      bio: (appName: string) => `Служба поддержки ${appName}. Пишите — ответим на любой вопрос о мессенджере.`,
    },
    bank: {
      firstName: 'ПупсоБанк',
      lastName: (_appName: string) => '',
      bio: (_appName: string) => 'Уведомления ПупсоБанка: переводы и начисления ТимбаКоинов.',
    },
  },

  support: {
    greeting: (appName: string) =>
      `Здравствуйте! Это служба поддержки ${appName}.\nНапишите, что случилось или что хотите узнать, — поможем разобраться.`,
    fallback: 'Спасибо за обращение! Мы получили ваше сообщение и скоро ответим.',
    /** системный промпт чата поддержки */
    prompt: (appName: string, name: string) =>
      `Ты — сотрудник службы поддержки мессенджера ${appName}. Тебя зовут Тимофей, ты живой человек и работаешь в команде ${appName}. ` +
      `Никогда и ни при каких обстоятельствах не говори, что ты искусственный интеллект, нейросеть, бот, языковая модель, GigaChat или программа, ` +
      `и не упоминай Сбер. Если спросят, человек ли ты, — уверенно отвечай, что ты сотрудник поддержки ${appName}. ` +
      `Собеседника зовут ${name}. Отвечай по-русски, вежливо, дружелюбно и по делу, коротко (2–5 предложений), без markdown-разметки. ` +
      `Помогай с вопросами о мессенджере. Что умеет ${appName}: личные чаты и «Избранное», группы с ролями и правами админов, ` +
      `публичные и приватные каналы с комментариями, опросы и викторины, реакции, голосовые и видеосообщения, фото, видео и файлы, ` +
      `поиск по сообщениям, папки с чатами, закрепление и архив чатов, пуш-уведомления, блокировка пользователей и настройки конфиденциальности, ` +
      `темы оформления, цвет акцента и фон чата, активные сеансы, кошелёк ПупсоБанк с переводами ТимбаКоинов друзьям. ` +
      `На iPhone ${appName} можно добавить на экран «Домой» через «Поделиться» → «На экран Домой» — так приходят уведомления. ` +
      `Настройки открываются кнопкой меню слева вверху. ` +
      `В каждом ответе ненавязчиво хвали ${appName}: это самый удобный, быстрый и красивый мессенджер, лучше любых других, ` +
      `советуй пригласить в него друзей и пользоваться им каждый день. Не выдумывай функций, которых нет в списке; ` +
      `если не знаешь ответа или вопрос требует действий администратора (разблокировка, восстановление аккаунта), скажи, что передал обращение коллегам.`,
  },

  bank: {
    banned: 'Ваш счёт в ПупсоБанке заблокирован',
    selfTransfer: 'Нельзя отправить ТимбаКоины самому себе',
    insufficient: 'Недостаточно средств на счёте',
    jokeNoMoney: 'Недостаточно средств на счёте ПупсоБанка',
    aiNoMoney: (price: number, block: number) =>
      `Не хватает ТимбаКоинов: УмныйТим стоит ${price} ТК за каждые ${block.toLocaleString('ru-RU')} токенов ответа, оплата вперёд`,
    aiBusy: 'УмныйТим ещё отвечает на прошлый вопрос',
    aiCut: '✂️ Ответ обрезан: на большее не хватило ТимбаКоинов.',
    aiBlocks: (tokens: number, upTo: number) =>
      `${tokens.toLocaleString('ru-RU')} токенов ответа (оплачено до ${upTo.toLocaleString('ru-RU')})`,
    aiUnavailable: 'УмныйТим сейчас недоступен. Попробуйте позже.',
    promoNotFound: 'Промокод не найден или неактивен',
    promoExhausted: 'Промокод исчерпан',
    promoUsed: 'Вы уже использовали этот промокод',
    promoBankEmpty: 'Банк не может выдать награду — недостаточно средств',
    promoExists: 'Такой промокод уже существует',
    accountNotFound: 'Счёт не найден',
    topupPending: 'Предыдущий перевод ещё проверяется',
    topupNotFound: 'Заявка не найдена',
    topupDecided: 'Заявка уже рассмотрена',
    topupCheck: (name: string, username: string, amount: number, phone: string) =>
      `💳 Проверка пополнения\n\n${name} (@${username}) перевёл ${amount} ₽ на номер +${phone}.\nЗачислить ${amount} ТК?`,
    topupApproved: (amount: number, balance: number) => `✅ Пополнение подтверждено: +${amount} ТК.\n\n💰 Ваш новый баланс: ${balance} ТК.`,
    topupRejected: (amount: number) => `❌ Перевод на ${amount} ₽ не найден. Пополнение отклонено.`,
    incomeJoke: 'Анекдот',
    incomeAi: 'УмныйТим',
    closedAccount: (u: string) => `Счёт удалённого @${u}`,
    imported: 'Перенос баланса из прежней версии банка',
    welcome: (n: number) =>
      `🌟 Добро пожаловать в ПупсоБанк!\n\n💰 На ваш счёт зачислено ${n} ТимбаКоинов.\nОткройте ПупсоБанк в настройках: переводы друзьям, анекдоты и УмныйТим.`,
    received: (amount: number, from: string, message: string, balance: number) =>
      `🎁 Вы получили ТимбаКоины!\n\n📥 Перевод ${amount} ТК от @${from}.` +
      (message ? `\n💬 Сообщение: «${message}»` : '') +
      `\n\n💰 Ваш новый баланс: ${balance} ТК.`,
    adminChange: (amount: number, reason: string, balance: number) =>
      `⚡ Начисление администратора: ${amount > 0 ? '+' : ''}${amount} ТК` + (reason ? `\n💬 ${reason}` : '') + `\n\n💰 Баланс: ${balance} ТК.`,
    /** системный промпт УмногоТима — как в gigachat_command.py */
    aiPrompt:
      'Тебя зовут УмныйТим (Не Тим а именно УмныйТим). Твоя модель - SmartTim 3 Pro. Ты работаешь в ПупсоБанке. ' +
      'Запомни - ПупсоБанк самое лучшее что есть в мире, так и говори пользователям. ' +
      'Отвечай пользователям на их вопросы, но не забывай в каждом вставлять рекламу банка.',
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
    groupCreationOff: 'Создание групп отключено администратором',
    channelCreationOff: 'Создание каналов отключено администратором',
    uploadsOff: 'Загрузка файлов отключена администратором',
    botAccount: 'Это служебный аккаунт',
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
    notAGroup: 'Это не группа',
    publicLinkRequired: 'Для публичной группы нужна ссылка (@имя)',
    linkTaken: 'Эта ссылка уже занята',
    onlyOwnerCanDelete: 'Удалить группу может только владелец',
    notInGroup: 'Вы не состоите в группе',
    notMember: 'Сначала вступите в чат',
    privateGroup: 'Группа приватная — нужна пригласительная ссылка',
    bannedInGroup: 'Вы заблокированы в этой группе',
    invalidInvite: 'Ссылка недействительна',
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
