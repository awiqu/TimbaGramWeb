<script setup>
import { onMounted, ref, watch } from 'vue'
import { useData } from 'vitepress'
const { isDark } = useData()
onMounted(() => {
  watch(isDark, (dark) => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#101d19' : '#f7f8f2')
  }, { immediate: true })
})
const menuOpen = ref(false)
const activeShot = ref('desktop')
const shots = {
  desktop: { light: '/site/screenshots/chat-desktop.webp', dark: '/site/screenshots/chat-desktop-dark.webp', alt: 'Настоящий интерфейс TimbaGram на компьютере: список чатов и переписка с Максимом', label: 'На компьютере' },
  mobile: { light: '/site/screenshots/chat-mobile.webp', dark: '/site/screenshots/chat-mobile-dark.webp', alt: 'Настоящий интерфейс TimbaGram на телефоне: личная переписка', label: 'На телефоне' },
}
const features = [
  { icon: '◇', title: 'Разговоры без расстояний', text: 'Личные чаты, голосовые сообщения и видеокружки. Отправляйте мысли так, как вам удобно.', link: 'chats', tag: 'Общение' },
  { icon: '◎', title: 'Слышать. Видеть. Быть рядом.', text: 'Аудио- и видеозвонки, разговоры в группе и показ экрана — когда сообщений недостаточно.', link: 'calls', tag: 'Звонки' },
  { icon: '✳', title: 'Соберите своих', text: 'Планы с друзьями в группах, новости в каналах. Реакции и опросы помогут всем быть на одной волне.', link: 'groups', tag: 'Сообщества' },
  { icon: '◈', title: 'Больше, чем переписка', text: 'Любимые стикеры, игры, ТимбаКоины и полезные боты. Маленькие поводы заглянуть ещё раз.', link: 'games', tag: 'Возможности' },
]
</script>
<template>
<div class="landing">
  <a class="landing-skip" href="#main">Перейти к содержимому</a>
  <header class="landing-header">
    <a class="landing-brand" href="/site/" aria-label="TimbaGram — главная"><img :src="'/site/logo.svg'" width="36" height="36" alt="" />TimbaGram</a>
    <button class="menu-toggle" type="button" :aria-expanded="menuOpen" aria-controls="landing-nav" @click="menuOpen = !menuOpen">{{ menuOpen ? 'Закрыть ✕' : 'Меню ☰' }}</button>
    <nav id="landing-nav" :class="{ 'is-open': menuOpen }" aria-label="Основная навигация">
      <a href="#features" @click="menuOpen = false">Возможности</a><a href="/site/guide/install.html">Установка</a><a href="/site/guide/getting-started.html">Справка <span><svg class="arrow-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 18 18 6M6 6h12v12" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" /></svg></span></a>
    </nav>
    <button class="theme-toggle" type="button" :aria-pressed="isDark" :aria-label="isDark ? 'Включить светлую тему' : 'Включить тёмную тему'" :title="isDark ? 'Светлая тема' : 'Тёмная тема'" @click="isDark = !isDark">
      <svg v-if="isDark" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" /></svg>
      <svg v-else viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M20.5 13.3A8.7 8.7 0 0 1 10.7 3.5a8.7 8.7 0 1 0 9.8 9.8Z" /></svg>
    </button>
    <!-- Explicit target bypasses VitePress routing for the separate messenger app. -->
    <a class="button button-small" href="/" target="_self"><span class="header-cta-full">Открыть мессенджер</span><span class="header-cta-short">Войти</span><span><svg class="arrow-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 18 18 6M6 6h12v12" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" /></svg></span></a>
  </header>
  <main id="main">
    <section class="landing-hero wrap">
      <div class="hero-copy">
        <div class="eyebrow"><span class="live-dot"></span> ВАШИ ЛЮДИ. ВАШЕ ПРОСТРАНСТВО.</div>
        <h1>Ближе друг<br />к <span class="hero-accent">другу.</span><svg class="spark" viewBox="0 0 70 70" fill="none" aria-hidden="true"><path d="M35 3v64M3 35h64M12 12l46 46M12 58l46-46" stroke="currentColor" stroke-width="6" /></svg></h1>
        <p class="hero-description">Для разговоров обо всём, больших планов<br class="desktop-break" /> и простого «как ты?». Всё это — TimbaGram.</p>
        <div class="hero-actions"><a class="button" href="/" target="_self">Начать общение <span><svg class="arrow-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 18 18 6M6 6h12v12" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" /></svg></span></a><a class="text-link" href="#preview">Заглянуть внутрь <span>↓</span></a></div>
        <p class="hero-note"><span>✓</span> Прямо в браузере <span class="note-separator">·</span> На телефоне и компьютере</p>
      </div>
      <div class="hero-visual" aria-label="Предпросмотр приложения">
        <div class="orbit orbit-one"></div><div class="orbit orbit-two"></div>
        <div class="visual-label"><span class="live-dot"></span> Место для ваших разговоров</div>
        <div class="hero-window"><div class="window-top"><span></span><span></span><span></span><b>TimbaGram</b><i><svg class="arrow-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 18 18 6M6 6h12v12" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" /></svg></i></div><img :src="isDark ? shots.desktop.dark : shots.desktop.light" width="1280" height="820" alt="Переписка с другом в TimbaGram — реальный интерфейс приложения" fetchpriority="high" /></div>
        <div class="floating-note"><span>✦</span><div>Всегда на одной волне<small>Чаты, звонки и немного больше</small></div></div>
        <span class="visual-caption">МЕНЬШЕ РАССТОЯНИЙ — БОЛЬШЕ ОБЩЕНИЯ</span>
      </div>
    </section>
    <div class="feature-strip"><div class="wrap"><span>Личные чаты <b><svg class="arrow-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 18 18 6M6 6h12v12" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" /></svg></b></span><span>Группы и каналы <b>✳</b></span><span>Аудио и видео <b>◎</b></span><span>Ваше настроение <b>✦</b></span></div></div>
    <section id="features" class="features-section wrap">
      <div class="section-heading"><div><p class="eyebrow">ОБЫЧНЫЕ ДНИ. НЕОБЫЧНО БЛИЗКИЕ ЛЮДИ.</p><h2>Для всего, что<br />хочется разделить.</h2></div><p>От короткого сообщения до разговора<br class="desktop-break" /> на весь вечер. Всё нужное уже рядом.</p></div>
      <div class="feature-grid"><a v-for="feature in features" :key="feature.title" :href="`/site/guide/${feature.link}.html`" class="feature-card"><div class="card-top"><span class="feature-icon">{{ feature.icon }}</span><span>{{ feature.tag }}</span><span class="card-arrow"><svg class="arrow-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 18 18 6M6 6h12v12" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" /></svg></span></div><h3>{{ feature.title }}</h3><p>{{ feature.text }}</p></a></div>
    </section>
    <section id="preview" class="preview-section">
      <div class="wrap"><div class="section-heading"><div><p class="eyebrow">ЗНАКОМЬТЕСЬ, TIMBAGRAM</p><h2>Привычно с первого «привет».</h2></div><p>Настоящий интерфейс приложения.<br />Переписка — демонстрационная.</p></div>
      <div class="preview-tabs" role="group" aria-label="Выберите устройство"><button v-for="(shot, key) in shots" :key="key" type="button" :aria-pressed="activeShot === key" @click="activeShot = key">{{ shot.label }}</button></div>
      <div class="screenshot-stage" :class="{ mobile: activeShot === 'mobile' }"><img :src="isDark ? shots[activeShot].dark : shots[activeShot].light" :alt="shots[activeShot].alt" :width="activeShot === 'desktop' ? 1280 : 390" :height="activeShot === 'desktop' ? 820 : 844" loading="lazy" /></div>
      <div class="preview-bottom"><span><span class="live-dot"></span> Один аккаунт. Разные экраны.</span><a class="text-link" href="/site/guide/themes.html">Настройте под себя <svg class="arrow-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 18 18 6M6 6h12v12" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" /></svg></a></div></div>
    </section>
    <section class="start-section wrap"><div><p class="eyebrow">НЕСКОЛЬКО ШАГОВ ДО ПЕРВОГО СООБЩЕНИЯ</p><h2>Ваши люди уже<br />стали чуть ближе.</h2><a class="button" href="/" target="_self">Открыть TimbaGram <span><svg class="arrow-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 18 18 6M6 6h12v12" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" /></svg></span></a><p class="start-help">Уже есть аккаунт? Вход — по той же кнопке.</p></div><ol class="start-steps"><li><span>01</span><div><h3>Откройте мессенджер</h3><p>Войдите в аккаунт или выберите «Регистрация».</p></div></li><li><span>02</span><div><h3>Найдите своих</h3><p>Найдите друга по @имени или создайте группу.</p></div></li><li><span>03</span><div><h3>Будьте на связи</h3><p>Добавьте приложение на главный экран.<br /><a href="/site/guide/install.html">Как установить <svg class="arrow-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 18 18 6M6 6h12v12" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" /></svg></a></p></div></li></ol></section>
    <section class="help-section wrap"><div><span class="eyebrow">ЕСТЬ ВОПРОСЫ?</span><h2>Поможем освоиться.</h2></div><div class="help-links"><a href="/site/guide/getting-started.html">Первые шаги <span><svg class="arrow-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 18 18 6M6 6h12v12" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" /></svg></span></a><a href="/site/faq.html">Частые вопросы <span><svg class="arrow-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 18 18 6M6 6h12v12" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" /></svg></span></a><a href="/site/bots/">Создать своего бота <span><svg class="arrow-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 18 18 6M6 6h12v12" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" /></svg></span></a><a href="/site/guide/support.html">Поддержка <span><svg class="arrow-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 18 18 6M6 6h12v12" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" /></svg></span></a></div></section>
  </main>
  <footer class="landing-footer wrap"><a class="landing-brand" href="/site/"><img :src="'/site/logo.svg'" width="28" height="28" alt="" />TimbaGram</a><span>Хорошие разговоры начинаются здесь.</span><a href="/site/changelog.html">Что нового <svg class="arrow-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 18 18 6M6 6h12v12" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" /></svg></a><small>© {{ new Date().getFullYear() }} TimbaGram</small></footer>
</div>
</template>
