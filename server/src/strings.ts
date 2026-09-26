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
  },

  labels: {
    adminName: 'Администратор',
    savedMessages: 'Избранное',
    deletedAccount: 'Удалённый аккаунт',
    deletedMessage: 'Удалённое сообщение',
    media: 'Медиа',
    defaultMaintenance: 'Мессенджер временно недоступен. Попробуйте позже.',
    clientNotBuilt: 'Клиент не собран. Запустите `npm run build` или используйте `npm run dev`.',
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
    usernameTaken: 'Этот юзернейм уже занят',
    invalidCredentials: 'Неверный юзернейм или пароль',
    adminUsernameLocked: 'Юзернейм администратора изменить нельзя',
    wrongPassword: 'Неверный текущий пароль',
    sessionNotFound: 'Сеанс не найден',
    userNotFound: 'Пользователь не найден',
    cannotBanAdmin: 'Нельзя заблокировать администратора',
    // чаты и группы
    chatNotFound: 'Чат не найден',
    noAccess: 'Нет доступа к этому чату',
    groupsOnly: 'Доступно только в группах',
    notAGroup: 'Это не группа',
    publicLinkRequired: 'Для публичной группы нужна ссылка (@username)',
    linkTaken: 'Эта ссылка уже занята',
    onlyOwnerCanDelete: 'Удалить группу может только владелец',
    notInGroup: 'Вы не состоите в группе',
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
    // сообщения
    cannotWrite: 'Вы не можете писать в этот чат',
    cannotWriteMuted: 'Вы не можете писать в этот чат (мут)',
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
