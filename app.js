/* StudyDeck — private, offline-friendly study planning in vanilla JavaScript */
(function () {
  'use strict';

  const STORAGE_KEY = 'studydeck.v1';
  const SCHEMA_VERSION = 1;
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  let toastTimer;
  let countdownTimer;
  let state = loadState();

  // ---------------------------------------------------------------------------
  // State, dates, and shared helpers
  // ---------------------------------------------------------------------------

  function createDefaultState() {
    return {
      version: SCHEMA_VERSION,
      examDate: '',
      topics: [],
      plan: [],
      planConfig: {
        dailyHours: 3,
        totalDays: 0,
        revisionDays: 0,
        generatedAt: null
      },
      cards: [],
      settings: { theme: 'system' },
      createdAt: new Date().toISOString(),
      updatedAt: null
    };
  }

  function loadState() {
    const fallback = createDefaultState();
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (!saved || typeof saved !== 'object') return fallback;
      return {
        ...fallback,
        ...saved,
        planConfig: { ...fallback.planConfig, ...(saved.planConfig || {}) },
        settings: { ...fallback.settings, ...(saved.settings || {}) },
        topics: Array.isArray(saved.topics) ? saved.topics : [],
        plan: Array.isArray(saved.plan) ? saved.plan : [],
        cards: Array.isArray(saved.cards) ? saved.cards : []
      };
    } catch (error) {
      console.warn('StudyDeck could not read saved data.', error);
      return fallback;
    }
  }

  function saveState() {
    state.updatedAt = new Date().toISOString();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (error) {
      console.error('StudyDeck could not save data.', error);
      showToast('Your browser could not save this change. Export a backup and check storage settings.');
      return false;
    }
  }

  function uid(prefix) {
    const id = window.crypto && typeof window.crypto.randomUUID === 'function'
      ? window.crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    return `${prefix}-${id}`;
  }

  function escapeHTML(value) {
    return String(value ?? '').replace(/[&<>'"]/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
    })[character]);
  }

  function icon(name, className = '') {
    return `<svg class="icon ${className}" aria-hidden="true"><use href="#icon-${name}"></use></svg>`;
  }

  function startOfToday() {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    return date;
  }

  function parseLocalDate(dateString) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateString || '')) return null;
    const [year, month, day] = dateString.split('-').map(Number);
    const date = new Date(year, month - 1, day);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
    date.setHours(0, 0, 0, 0);
    return date;
  }

  function toISODate(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function addDays(date, days) {
    const result = new Date(date);
    result.setDate(result.getDate() + days);
    return result;
  }

  function calendarDaysBetween(from, to) {
    return Math.round((startOfDay(to) - startOfDay(from)) / 86400000);
  }

  function startOfDay(date) {
    const result = new Date(date);
    result.setHours(0, 0, 0, 0);
    return result;
  }

  function formatDate(dateString, options = {}) {
    const date = parseLocalDate(dateString);
    if (!date) return 'Not set';
    return new Intl.DateTimeFormat(undefined, {
      month: 'short', day: 'numeric', year: 'numeric', ...options
    }).format(date);
  }

  function formatMinutes(minutes) {
    const value = Math.max(0, Math.round(Number(minutes) || 0));
    if (value < 60) return `${value} min`;
    const hours = Math.floor(value / 60);
    const remainder = value % 60;
    return remainder ? `${hours}h ${remainder}m` : `${hours}h`;
  }

  function pluralize(count, singular, plural = `${singular}s`) {
    return `${count} ${count === 1 ? singular : plural}`;
  }

  function getAllTasks() {
    return state.plan.flatMap((day) => Array.isArray(day.items) ? day.items : []);
  }

  function getPlanProgress() {
    const tasks = getAllTasks();
    const completed = tasks.filter((task) => task.done).length;
    return {
      total: tasks.length,
      completed,
      percent: tasks.length ? Math.round((completed / tasks.length) * 100) : 0
    };
  }

  function isCardDue(card) {
    return !card.dueAt || new Date(card.dueAt).getTime() <= Date.now();
  }

  function showToast(message) {
    const toast = $('#toast');
    if (!toast) return;
    window.clearTimeout(toastTimer);
    $('#toast-message').textContent = message;
    toast.hidden = false;
    toastTimer = window.setTimeout(() => { toast.hidden = true; }, 4500);
  }

  // ---------------------------------------------------------------------------
  // Navigation and appearance
  // ---------------------------------------------------------------------------

  function currentView() {
    const view = window.location.hash.replace('#', '');
    return ['dashboard', 'plan', 'flashcards'].includes(view) ? view : 'dashboard';
  }

  function renderNavigation(focusHeading = false) {
    const activeView = currentView();
    $$('.view').forEach((view) => { view.hidden = view.dataset.view !== activeView; });
    $$('[data-nav]').forEach((link) => {
      if (link.dataset.nav === activeView) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    const titles = {
      dashboard: 'StudyDeck — Your path to exam day',
      plan: 'Study plan — StudyDeck',
      flashcards: 'Flashcards — StudyDeck'
    };
    document.title = titles[activeView];
    if (focusHeading) {
      const heading = $(`#${activeView}-view h1`);
      if (heading) heading.focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }

  function applyTheme() {
    const preference = state.settings.theme;
    const resolved = preference === 'light' || preference === 'dark'
      ? preference
      : (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    document.documentElement.dataset.theme = resolved;
    const next = resolved === 'dark' ? 'light' : 'dark';
    const button = $('#theme-toggle');
    button.setAttribute('aria-label', `Switch to ${next} mode`);
    button.setAttribute('title', `Switch to ${next} mode`);
    $('meta[name="theme-color"]').setAttribute('content', resolved === 'dark' ? '#12141d' : '#f5f6fa');
  }

  // ---------------------------------------------------------------------------
  // Dashboard and countdown
  // ---------------------------------------------------------------------------

  function updateCountdown() {
    const examDate = parseLocalDate(state.examDate);
    const card = $('.countdown-card');
    card.classList.remove('is-exam-day', 'is-past');
    if (!examDate) {
      ['days', 'hours', 'minutes', 'seconds'].forEach((unit) => {
        $(`#countdown-${unit}`).textContent = '--';
      });
      $('#exam-date-label').textContent = 'Set your exam date to start the countdown.';
      return;
    }

    const difference = examDate.getTime() - Date.now();
    const isToday = toISODate(examDate) === toISODate(startOfToday());
    if (difference <= 0) {
      const values = isToday ? ['Exam', 'day', '', ''] : ['Date', 'passed', '', ''];
      ['days', 'hours', 'minutes', 'seconds'].forEach((unit, index) => {
        $(`#countdown-${unit}`).textContent = values[index];
      });
      card.classList.add(isToday ? 'is-exam-day' : 'is-past');
      $('#exam-date-label').textContent = isToday
        ? `Today’s the day — ${formatDate(state.examDate)}. You’ve got this.`
        : `${formatDate(state.examDate)} has passed. Set a new goal when you’re ready.`;
      return;
    }

    const totalSeconds = Math.floor(difference / 1000);
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    $('#countdown-days').textContent = String(days);
    $('#countdown-hours').textContent = String(hours).padStart(2, '0');
    $('#countdown-minutes').textContent = String(minutes).padStart(2, '0');
    $('#countdown-seconds').textContent = String(seconds).padStart(2, '0');
    $('#exam-date-label').textContent = formatDate(state.examDate, { weekday: 'long' });
  }

  function renderDashboard() {
    const progress = getPlanProgress();
    const dueCards = state.cards.filter(isCardDue).length;
    const totalMinutes = getAllTasks().reduce((sum, task) => sum + (Number(task.minutes) || 0), 0);
    const completedMinutes = getAllTasks().filter((task) => task.done).reduce((sum, task) => sum + (Number(task.minutes) || 0), 0);

    $('#stat-progress').innerHTML = `${progress.percent}<span>%</span>`;
    $('#stat-progress-caption').textContent = progress.total
      ? `${progress.completed} of ${progress.total} tasks complete`
      : 'No tasks completed yet';
    $('#overall-progress').setAttribute('aria-valuenow', String(progress.percent));
    $('#overall-progress-bar').style.width = `${progress.percent}%`;
    $('#stat-hours').innerHTML = `${Number((totalMinutes / 60).toFixed(1))}<span> hrs</span>`;
    $('#stat-hours-caption').textContent = totalMinutes
      ? `${Number((completedMinutes / 60).toFixed(1))} hours checked off`
      : 'Build a plan to see your hours';
    $('#stat-due').textContent = String(dueCards);
    $('#stat-due-caption').textContent = state.cards.length
      ? `${pluralize(state.cards.length, 'card')} in your deck`
      : 'Add cards to start reviewing';
    $('#review-banner-text').textContent = state.cards.length
      ? (dueCards ? `${pluralize(dueCards, 'card')} ready for a quick review.` : 'You’re all caught up. Extra practice is always available.')
      : 'Create flashcards and turn spare moments into progress.';

    $('#dashboard-plan-cta span').textContent = state.plan.length ? 'View my study plan' : 'Build my study plan';
    $('#dashboard-description').textContent = state.plan.length
      ? `${progress.percent}% of your plan is complete. Keep going—every checked task brings exam day within reach.`
      : 'Turn your exam date into a focused, achievable plan—then show up one day at a time.';
    $('#today-date-chip').textContent = formatDate(toISODate(startOfToday()), { weekday: 'short', year: undefined });

    renderTodayPreview();
    renderWeekPreview();
    updateCountdown();
  }

  function renderTodayPreview() {
    const container = $('#today-content');
    const today = toISODate(startOfToday());
    const day = state.plan.find((entry) => entry.date === today);
    if (!day) {
      container.innerHTML = `<div class="empty-inline"><span class="empty-icon">${icon(state.plan.length ? 'check' : 'calendar')}</span><h3>${state.plan.length ? 'No session scheduled today' : 'Your day, with a clear focus'}</h3><p>${state.plan.length ? 'Rest is part of the process. Your next scheduled session is waiting in your plan.' : 'Generate a plan and today’s topics will appear right here.'}</p><a class="text-link" href="#plan">${state.plan.length ? 'Open study plan' : 'Create your plan'} ${icon('arrow')}</a></div>`;
      return;
    }

    const completed = day.items.filter((item) => item.done).length;
    const percent = day.items.length ? Math.round((completed / day.items.length) * 100) : 0;
    const visibleItems = day.items.slice(0, 4);
    container.innerHTML = `
      <div class="today-summary"><span>${completed} of ${day.items.length} tasks complete</span><strong>${percent}%</strong></div>
      <div class="progress-track" role="progressbar" aria-label="Today's progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}"><span style="width:${percent}%"></span></div>
      <ul class="task-list">${visibleItems.map((item) => taskTemplate(item, day.id, 'dashboard')).join('')}</ul>
      ${day.items.length > 4 ? `<div class="today-footer"><a class="text-link" href="#plan">See ${day.items.length - 4} more ${icon('arrow')}</a></div>` : ''}`;
  }

  function renderWeekPreview() {
    const container = $('#week-content');
    if (!state.plan.length) {
      container.innerHTML = `<div class="empty-inline"><span class="empty-icon">${icon('book')}</span><h3>Your week at a glance</h3><p>Once your plan is ready, upcoming study and revision days will show up here.</p></div>`;
      return;
    }

    const today = startOfToday();
    const upcoming = state.plan.filter((day) => day.date >= toISODate(today)).slice(0, 5);
    if (!upcoming.length) {
      container.innerHTML = `<div class="empty-inline"><span class="empty-icon">${icon('check')}</span><h3>You reached the finish line</h3><p>This plan is complete. Start a new plan whenever your next goal is ready.</p></div>`;
      return;
    }

    container.innerHTML = `<div class="week-list">${upcoming.map((day) => {
      const date = parseLocalDate(day.date);
      const isToday = day.date === toISODate(today);
      const complete = day.items.length && day.items.every((item) => item.done);
      const subjects = [...new Set(day.items.map((item) => item.subject).filter(Boolean))];
      return `<div class="week-day ${isToday ? 'is-today' : ''}">
        <span class="week-date"><span>${new Intl.DateTimeFormat(undefined, { weekday: 'short' }).format(date)}</span><strong>${date.getDate()}</strong></span>
        <div class="week-day-info"><strong>${day.kind === 'study' ? (subjects.join(', ') || 'Study session') : day.kind === 'mock' ? 'Mock test & review' : 'Revision session'}</strong><span>${pluralize(day.items.length, 'task')} · ${formatMinutes(day.items.reduce((sum, item) => sum + item.minutes, 0))}</span></div>
        <span class="week-day-status ${complete ? 'done' : escapeHTML(day.kind)}" aria-label="${complete ? 'Complete' : escapeHTML(day.kind)}"></span>
      </div>`;
    }).join('')}</div>`;
  }

  function taskTemplate(item, dayId, source) {
    const inputId = `${source}-${dayId}-${item.id}`;
    return `<li class="task-item ${item.done ? 'is-complete' : ''}">
      <label class="task-check" for="${escapeHTML(inputId)}">
        <input type="checkbox" id="${escapeHTML(inputId)}" data-task-id="${escapeHTML(item.id)}" data-day-id="${escapeHTML(dayId)}" ${item.done ? 'checked' : ''}>
        <span class="checkmark">${icon('check')}</span><span class="sr-only">Mark ${escapeHTML(item.title)} ${item.done ? 'not complete' : 'complete'}</span>
      </label>
      <div class="task-copy"><label class="task-title" for="${escapeHTML(inputId)}">${escapeHTML(item.title)}</label><div class="task-meta">${item.subject ? `<span class="subject-name">${escapeHTML(item.subject)}</span>` : ''}<span class="meta-dot">${formatMinutes(item.minutes)}</span></div></div>
    </li>`;
  }

  // Feature renderers are expanded in their dedicated sections below.
  function renderPlan() {
    const hasPlan = state.plan.length > 0;
    $('#plan-builder-layout').hidden = hasPlan;
    $('#plan-output').hidden = !hasPlan;
    $('#edit-plan-button').hidden = !hasPlan;
  }

  function renderFlashcards() {
    const hasCards = state.cards.length > 0;
    $('#flashcard-empty').hidden = hasCards;
    $('#flashcard-library').hidden = !hasCards;
    $('#start-quiz-button').disabled = !hasCards;
  }

  function renderAll() {
    applyTheme();
    renderDashboard();
    renderPlan();
    renderFlashcards();
  }

  // ---------------------------------------------------------------------------
  // Events and startup
  // ---------------------------------------------------------------------------

  function bindShellEvents() {
    window.addEventListener('hashchange', () => renderNavigation(true));
    $('#theme-toggle').addEventListener('click', () => {
      const resolved = document.documentElement.dataset.theme;
      state.settings.theme = resolved === 'dark' ? 'light' : 'dark';
      applyTheme();
      saveState();
    });

    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      if (state.settings.theme === 'system') applyTheme();
    });

    $('#dismiss-toast').addEventListener('click', () => {
      window.clearTimeout(toastTimer);
      $('#toast').hidden = true;
    });

    const openDeck = () => {
      window.location.hash = 'flashcards';
      if (!state.cards.length) showToast('Add your first flashcard, then come back for a quiz.');
    };
    $('#dashboard-quiz-cta').addEventListener('click', openDeck);
    $('#review-quiz-cta').addEventListener('click', openDeck);

    window.addEventListener('storage', (event) => {
      if (event.key !== STORAGE_KEY) return;
      state = loadState();
      renderAll();
    });
  }

  function init() {
    $('#exam-date').min = toISODate(addDays(startOfToday(), 1));
    $('#today-date-chip').textContent = formatDate(toISODate(startOfToday()), { weekday: 'short', year: undefined });
    bindShellEvents();
    renderNavigation();
    renderAll();
    window.clearInterval(countdownTimer);
    countdownTimer = window.setInterval(updateCountdown, 1000);
  }

  init();
}());
