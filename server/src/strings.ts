/**
 * Тексты, которые формирует сервер: служебные сообщения в группах и сообщения об ошибках
 * (их пользователь видит во всплывающих уведомлениях).
 *
 * Надписи интерфейса — в client/src/strings.ts.
 * Тексты проверки полей (длина пароля, формат юзернейма) — в shared/src/schemas.ts.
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
    left: (who: string) => `${who} сбежал(а) из группы`,
    joined: (who: string) => `${who} вбежал(а) в группу`,
    joinedByLink: (who: string) => `${who} вбежал(а) в группу по ссылке`,
    kicked: (who: string, whom: string) => `${who} выкинул(а) ${whom}`,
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
  },

  labels: {
    adminName: 'Бог',
    savedMessages: 'ТимИзбранное',
    deletedAccount: 'Соженный аккаунт',
    deletedMessage: 'Соженное сообщение',
    media: 'Медиа',
    photo: 'Фото',
    video: 'Видео',
    pollPreview: (question: string) => `📊 ${question}`,
    defaultMaintenance: 'TimbaGram временно уничтожен. Попробуйте позже.',
    clientNotBuilt: 'npm run build` или `npm run dev`.',
  },

  errors: {
    // общие
    notFound: 'Не найдено',
    forbidden: 'Иш ты какой хитрый',
    unauthorized: 'Требуется вход',
    internal: 'Все сломалось!',
    invalidData: 'Некорректные данные',
    invalidId: 'Некорректный id',
    rateLimited: 'Слишком много попыток. Подождите немного.',
    // аккаунт
    banned: 'Ваш аккаунт заблокирован😈',
    adminOnly: 'Только для бога',
    registrationClosed: 'Регистрация уничтожена',
    usernameTaken: 'Этот ТимНейм уже занят',
    invalidCredentials: 'Неверный ТимНейм или пароль',
    adminUsernameLocked: 'ТимНейм бога изменить нельзя',
    wrongPassword: 'Неверный текущий пароль',
    sessionNotFound: 'Сеанс не найден',
    userNotFound: 'Пользователь не найден',
    cannotBanAdmin: 'Нельзя заблокировать бога',
    // чаты и группы
    chatNotFound: 'Чат не найден',
    noAccess: 'Нет доступа к этому чату',
    groupsOnly: 'Доступно только в группах',
    notAGroup: 'Это не группа',
    publicLinkRequired: 'Для публичной группы нужна ссылка (@ТимНейм)',
    linkTaken: 'Эта ссылка уже занята',
    onlyOwnerCanDelete: 'Удалить группу может только владелец',
    notInGroup: 'Вы не состоите в группе',
    notMember: 'Сначала вступите в чат',
    privateGroup: 'Группа секретная — нужна пригласительная ссылка',
    bannedInGroup: 'Вы заблокированы в этой группе',
    invalidInvite: 'Ссылка недействительна',
    cannotInvite: 'Нет права добавлять Тимов',
    memberNotFound: 'Тим не найден',
    cannotEditRights: 'Нельзя изменить права этого тима',
    ownerRightsViaTransfer: 'Права владельца меняются только передачей владения',
    cannotKick: 'Нельзя выкинуть этого тима',
    cannotBan: 'Нельзя заблокировать этого тима',
    cannotMute: 'Нельзя ограничить этого тима',
    onlyOwnerCanTransfer: 'Только владелец может передать права',
    notAChannel: 'Это не канал',
    membersHidden: 'Список подписчиков видят только администраторы канала',
    privateChannel: 'Канал секретный — нужна пригласительная ссылка',
    bannedInChannel: 'Вы заблокированы в этом канале',
    readersUnavailable: 'Список прочитавших недоступен для этого сообщения',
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
    cannotWriteMuted: 'Вы немой в этом чате)',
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
