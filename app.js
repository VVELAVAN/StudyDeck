/* StudyDeck — private, offline-friendly study planning in vanilla JavaScript */
(function () {
  'use strict';

  const STORAGE_KEY = 'studydeck.v1';
  const SCHEMA_VERSION = 1;
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  let toastTimer;
  let countdownTimer;
  let quizSession = null;
  let pendingImport = null;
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
      const heading = $$(`#${activeView}-view h1`).find((element) => !element.closest('[hidden]'));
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
        <span class="week-day-status ${complete ? 'done' : escapeHTML(day.kind)}" role="img" aria-label="${complete ? 'Complete' : escapeHTML(day.kind)}"></span>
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

  // ---------------------------------------------------------------------------
  // Plan generation and daily checklist
  // ---------------------------------------------------------------------------

  function parseTopicLines(value) {
    return String(value || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
      const separator = line.indexOf(':');
      const hasSubject = separator > 0 && separator < line.length - 1;
      const subject = (hasSubject ? line.slice(0, separator) : 'General').trim();
      const title = (hasSubject ? line.slice(separator + 1) : line).trim();
      return { id: uid('topic'), subject: subject || 'General', title };
    }).filter((topic) => topic.title);
  }

  function revisionDayCount(totalDays) {
    if (totalDays >= 8) return 3;
    if (totalDays >= 3) return 2;
    if (totalDays === 2) return 1;
    return 0;
  }

  // Split a small topic list into manageable parts so no learning day is empty.
  function createStudyUnits(topics, learningDays) {
    if (topics.length >= learningDays) {
      return topics.map((topic) => ({ ...topic, unitTitle: topic.title }));
    }
    const units = [];
    const baseParts = Math.floor(learningDays / topics.length);
    const extraParts = learningDays % topics.length;
    topics.forEach((topic, topicIndex) => {
      const parts = baseParts + (topicIndex < extraParts ? 1 : 0);
      for (let part = 0; part < parts; part += 1) {
        units.push({
          ...topic,
          unitTitle: `${topic.title} · Part ${part + 1}/${parts}`
        });
      }
    });
    return units;
  }

  function distributeUnits(units, dayCount) {
    const days = Array.from({ length: dayCount }, () => []);
    units.forEach((unit, index) => {
      const dayIndex = Math.min(dayCount - 1, Math.floor((index * dayCount) / units.length));
      days[dayIndex].push(unit);
    });
    return days;
  }

  // Largest-remainder allocation keeps every day's minutes equal to the chosen pace.
  function allocateMinutes(totalMinutes, count, weights = []) {
    if (!count) return [];
    const safeWeights = Array.from({ length: count }, (_, index) => weights[index] || 1);
    const weightTotal = safeWeights.reduce((sum, weight) => sum + weight, 0);
    const raw = safeWeights.map((weight) => (totalMinutes * weight) / weightTotal);
    const minutes = raw.map(Math.floor);
    let remainder = Math.round(totalMinutes) - minutes.reduce((sum, value) => sum + value, 0);
    const order = raw.map((value, index) => ({ index, fraction: value - Math.floor(value) }))
      .sort((a, b) => b.fraction - a.fraction);
    let cursor = 0;
    while (remainder > 0) {
      minutes[order[cursor % order.length].index] += 1;
      remainder -= 1;
      cursor += 1;
    }
    return minutes;
  }

  function generatePlan(topics, examDate, dailyHours) {
    const today = startOfToday();
    const exam = parseLocalDate(examDate);
    const totalDays = calendarDaysBetween(today, exam);
    const reservedDays = revisionDayCount(totalDays);
    const learningDays = totalDays - reservedDays;
    const dailyMinutes = Math.round(dailyHours * 60);
    const units = createStudyUnits(topics, learningDays);
    const learningAssignments = distributeUnits(units, learningDays);
    const plan = [];

    learningAssignments.forEach((assignedUnits, dayIndex) => {
      const minutes = allocateMinutes(dailyMinutes, assignedUnits.length);
      plan.push({
        id: uid('day'),
        date: toISODate(addDays(today, dayIndex)),
        kind: 'study',
        items: assignedUnits.map((unit, index) => ({
          id: uid('task'),
          topicId: unit.id,
          subject: unit.subject,
          title: unit.unitTitle,
          type: 'topic',
          minutes: minutes[index],
          done: false
        }))
      });
    });

    const revisionOnlyDays = Math.max(0, reservedDays - 1);
    const revisionAssignments = revisionOnlyDays
      ? distributeUnits(topics.map((topic) => ({ ...topic, unitTitle: topic.title })), revisionOnlyDays)
      : [];

    for (let revisionIndex = 0; revisionIndex < revisionOnlyDays; revisionIndex += 1) {
      const assignedTopics = revisionAssignments[revisionIndex];
      const items = assignedTopics.map((topic) => ({
        topicId: topic.id,
        subject: topic.subject,
        title: `Revise ${topic.title}`,
        type: 'revision'
      }));
      items.push({ subject: 'All topics', title: 'Active recall with flashcards', type: 'recall' });
      if (!assignedTopics.length) {
        items.push({ subject: 'All topics', title: 'Review notes and difficult questions', type: 'revision' });
      }
      const minutes = allocateMinutes(dailyMinutes, items.length);
      plan.push({
        id: uid('day'),
        date: toISODate(addDays(today, learningDays + revisionIndex)),
        kind: 'revision',
        items: items.map((item, index) => ({
          id: uid('task'), topicId: item.topicId || null, minutes: minutes[index], done: false, ...item
        }))
      });
    }

    if (reservedDays) {
      const mockItems = [
        { subject: 'Mock test', title: 'Complete a timed mock test', type: 'mock' },
        { subject: 'Mock test', title: 'Review mistakes and note weak areas', type: 'review' },
        { subject: 'Final prep', title: 'Prepare a final quick-review sheet', type: 'revision' }
      ];
      const minutes = allocateMinutes(dailyMinutes, mockItems.length, [0.6, 0.25, 0.15]);
      plan.push({
        id: uid('day'),
        date: toISODate(addDays(today, totalDays - 1)),
        kind: 'mock',
        items: mockItems.map((item, index) => ({
          id: uid('task'), topicId: null, minutes: minutes[index], done: false, ...item
        }))
      });
    }

    return { plan, totalDays, reservedDays, dailyMinutes };
  }

  function showPlanBuilder(editing = false) {
    $('#plan-builder-layout').hidden = false;
    $('#plan-output').hidden = true;
    $('#edit-plan-button').hidden = true;
    $('#cancel-plan-edit').hidden = !editing;
    $('#generate-button-label').textContent = editing ? 'Regenerate my plan' : 'Generate my plan';
    $('#plan-form-title').textContent = editing ? 'Adjust your study plan' : 'Build your path to exam day';
    if (editing) {
      $('#exam-date').value = state.examDate;
      $('#study-hours').value = state.planConfig.dailyHours;
      $('#topics-input').value = state.topics.map((topic) => topic.subject === 'General' ? topic.title : `${topic.subject}: ${topic.title}`).join('\n');
      updateTopicCount();
      $('#plan-form-title').scrollIntoView({ behavior: 'smooth', block: 'start' });
      $('#exam-date').focus({ preventScroll: true });
    }
  }

  function updateTopicCount() {
    const count = String($('#topics-input').value || '').split(/\r?\n/).filter((line) => line.trim()).length;
    $('#topic-count').textContent = pluralize(count, 'topic');
  }

  function validatePlanForm() {
    const examDate = $('#exam-date').value;
    const hours = Number($('#study-hours').value);
    const topics = parseTopicLines($('#topics-input').value);
    const exam = parseLocalDate(examDate);
    const error = $('#plan-form-error');
    $$('#plan-form [aria-invalid="true"]').forEach((field) => field.removeAttribute('aria-invalid'));

    let message = '';
    let invalidField = null;
    if (!exam || calendarDaysBetween(startOfToday(), exam) < 1) {
      message = 'Choose an exam date after today so there is time to build your plan.';
      invalidField = $('#exam-date');
    } else if (!Number.isFinite(hours) || hours < 0.5 || hours > 16) {
      message = 'Study time must be between 0.5 and 16 hours per day.';
      invalidField = $('#study-hours');
    } else if (!topics.length) {
      message = 'Add at least one subject or topic, with one topic per line.';
      invalidField = $('#topics-input');
    } else if (topics.length > 200) {
      message = 'Keep your plan to 200 topics or fewer. Try combining closely related topics.';
      invalidField = $('#topics-input');
    } else if (calendarDaysBetween(startOfToday(), exam) > 3650) {
      message = 'Choose an exam date within the next 10 years.';
      invalidField = $('#exam-date');
    }

    if (message) {
      error.textContent = message;
      invalidField.setAttribute('aria-invalid', 'true');
      invalidField.focus();
      return null;
    }
    error.textContent = '';
    return { examDate, hours, topics };
  }

  function handlePlanSubmit(event) {
    event.preventDefault();
    const values = validatePlanForm();
    if (!values) return;
    if (state.plan.length) {
      const approved = window.confirm('Regenerating your plan will replace the current schedule and its checklist progress. Your flashcards will not be changed. Continue?');
      if (!approved) return;
    }

    const generated = generatePlan(values.topics, values.examDate, values.hours);
    if (generated.plan.some((day) => day.items.some((item) => item.minutes < 1))) {
      $('#plan-form-error').textContent = 'There are too many sessions for the available study time. Add more days, increase your daily hours, or combine related topics.';
      return;
    }

    state.examDate = values.examDate;
    state.topics = values.topics;
    state.plan = generated.plan;
    state.planConfig = {
      dailyHours: values.hours,
      totalDays: generated.totalDays,
      revisionDays: generated.reservedDays,
      generatedAt: new Date().toISOString()
    };
    saveState();
    $('#plan-form').reset();
    $('#study-hours').value = values.hours;
    updateTopicCount();
    $('#plan-form-error').textContent = '';
    renderAll();
    showToast(`Your ${pluralize(generated.totalDays, 'day')} plan is ready. Let’s get started.`);
    $('#plan-title').focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function dayTitle(day) {
    const date = parseLocalDate(day.date);
    return new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).format(date);
  }

  function daySubtitle(day) {
    if (day.kind === 'mock') return 'Simulate exam conditions, then learn from every mistake';
    if (day.kind === 'revision') return 'Review key topics and strengthen active recall';
    const titles = [...new Set(day.items.map((item) => item.title))];
    return titles.join(' · ');
  }

  function dayTemplate(day) {
    const date = parseLocalDate(day.date);
    const today = toISODate(startOfToday());
    const complete = day.items.length > 0 && day.items.every((item) => item.done);
    const completed = day.items.filter((item) => item.done).length;
    const percent = day.items.length ? Math.round((completed / day.items.length) * 100) : 0;
    const totalMinutes = day.items.reduce((sum, item) => sum + (Number(item.minutes) || 0), 0);
    const kindLabel = day.kind === 'study' ? 'Study' : day.kind === 'revision' ? 'Revision' : 'Mock test';
    return `<details class="day-card ${day.date === today ? 'is-today' : ''} ${complete ? 'is-complete' : ''}" data-day-card="${escapeHTML(day.id)}">
      <summary>
        <span class="day-date-block"><span>${new Intl.DateTimeFormat(undefined, { month: 'short' }).format(date)}</span><strong>${date.getDate()}</strong><span>${new Intl.DateTimeFormat(undefined, { weekday: 'short' }).format(date)}</span></span>
        <div class="day-heading"><div class="day-title-row"><h3>${escapeHTML(dayTitle(day))}</h3>${day.date === today ? '<span class="today-label">Today</span>' : ''}<span class="type-pill ${escapeHTML(day.kind)}">${kindLabel}</span></div><p class="day-subtitle">${escapeHTML(daySubtitle(day))}</p></div>
        <div class="day-summary-progress"><div><span>${completed}/${day.items.length} done</span><strong>${percent}%</strong></div><div class="progress-track"><span style="width:${percent}%"></span></div></div>
        <span class="day-time">${icon('clock')} ${formatMinutes(totalMinutes)}</span>
        <span class="day-chevron">${icon('chevron')}</span>
      </summary>
      <div class="day-card-body"><ul class="day-tasks">${day.items.map((item) => taskTemplate(item, day.id, 'schedule')).join('')}</ul></div>
    </details>`;
  }

  function renderPlan() {
    const hasPlan = state.plan.length > 0;
    const openDays = new Set($$('#schedule-list details[open]').map((details) => details.dataset.dayCard));
    const hadSchedule = $('#schedule-list').children.length > 0;
    $('#plan-builder-layout').hidden = hasPlan;
    $('#plan-output').hidden = !hasPlan;
    $('#edit-plan-button').hidden = !hasPlan;
    if (!hasPlan) {
      $('#schedule-list').innerHTML = '';
      $('#study-hours').value = state.planConfig.dailyHours || 3;
      if (state.examDate && parseLocalDate(state.examDate) > startOfToday()) $('#exam-date').value = state.examDate;
      updateTopicCount();
      return;
    }

    const progress = getPlanProgress();
    $('#plan-overview-title').textContent = progress.percent === 100 ? 'Plan complete — great work' : progress.percent ? 'Plan in progress' : 'Your roadmap is ready';
    $('#plan-progress-copy').textContent = `${progress.completed} of ${progress.total} tasks complete`;
    $('#plan-progress-percent').textContent = `${progress.percent}%`;
    $('#plan-progress').setAttribute('aria-valuenow', String(progress.percent));
    $('#plan-progress-bar').style.width = `${progress.percent}%`;
    $('#plan-exam-date').textContent = formatDate(state.examDate, { year: undefined });
    $('#plan-daily-hours').textContent = `${state.planConfig.dailyHours} ${Number(state.planConfig.dailyHours) === 1 ? 'hour' : 'hours'}`;
    $('#plan-revision-days').textContent = state.planConfig.revisionDays ? `${pluralize(state.planConfig.revisionDays, 'final day')}` : 'Included in study';
    $('#schedule-caption').textContent = `${pluralize(state.planConfig.totalDays, 'day')} · ${pluralize(state.topics.length, 'topic')} · ${state.planConfig.revisionDays ? `Last ${state.planConfig.revisionDays} days reserved` : 'Revision included'}`;
    $('#schedule-list').innerHTML = state.plan.map(dayTemplate).join('');

    if (hadSchedule) {
      $$('#schedule-list details').forEach((details) => { details.open = openDays.has(details.dataset.dayCard); });
    } else {
      const today = toISODate(startOfToday());
      const firstOpen = state.plan.find((day) => day.date >= today && day.items.some((item) => !item.done)) || state.plan[0];
      const details = $(`[data-day-card="${firstOpen.id}"]`);
      if (details) details.open = true;
    }
    const allOpen = $$('#schedule-list details').every((details) => details.open);
    $('#toggle-all-days').textContent = allOpen ? 'Collapse all' : 'Expand all';
  }

  function handleTaskChange(event) {
    const input = event.target.closest('input[data-task-id]');
    if (!input) return;
    const day = state.plan.find((entry) => entry.id === input.dataset.dayId);
    const task = day && day.items.find((item) => item.id === input.dataset.taskId);
    if (!task) return;
    task.done = input.checked;
    saveState();
    const focusId = input.id;
    const shouldRestoreFocus = (currentView() === 'plan' && focusId.startsWith('schedule-'))
      || (currentView() === 'dashboard' && focusId.startsWith('dashboard-'));
    renderDashboard();
    renderPlan();
    if (shouldRestoreFocus) {
      const replacement = $$('input[data-task-id]').find((checkbox) => checkbox.id === focusId);
      if (replacement) replacement.focus({ preventScroll: true });
    }
    const dayComplete = day.items.every((item) => item.done);
    if (dayComplete) showToast('Day complete. Excellent work—take a well-earned break.');
  }

  function bindPlanEvents() {
    $('#plan-form').addEventListener('submit', handlePlanSubmit);
    $('#topics-input').addEventListener('input', updateTopicCount);
    $('#plan-form').addEventListener('input', () => { $('#plan-form-error').textContent = ''; });
    $('#edit-plan-button').addEventListener('click', () => showPlanBuilder(true));
    $('#cancel-plan-edit').addEventListener('click', () => {
      $('#plan-form-error').textContent = '';
      renderPlan();
    });
    $('#toggle-all-days').addEventListener('click', () => {
      const days = $$('#schedule-list details');
      const shouldOpen = !days.every((details) => details.open);
      days.forEach((details) => { details.open = shouldOpen; });
      $('#toggle-all-days').textContent = shouldOpen ? 'Collapse all' : 'Expand all';
    });
    $('#jump-today').addEventListener('click', () => {
      const today = toISODate(startOfToday());
      const target = state.plan.find((day) => day.date === today) || state.plan.find((day) => day.date > today) || state.plan[state.plan.length - 1];
      if (!target) return;
      const details = $(`[data-day-card="${target.id}"]`);
      if (!details) return;
      details.open = true;
      details.scrollIntoView({ behavior: 'smooth', block: 'start' });
      $('summary', details).focus({ preventScroll: true });
    });
    document.addEventListener('change', handleTaskChange);
  }

  // ---------------------------------------------------------------------------
  // Flashcard library and lightweight spaced repetition
  // ---------------------------------------------------------------------------

  function cardTopics() {
    return [...new Set(state.cards.map((card) => card.topic).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b));
  }

  function openCardDialog(cardId = null) {
    const form = $('#card-form');
    form.reset();
    $('#card-form-error').textContent = '';
    $('#card-id').value = '';
    const suggestions = new Set(cardTopics());
    state.topics.forEach((topic) => suggestions.add(topic.subject === 'General' ? topic.title : `${topic.subject}: ${topic.title}`));
    $('#topic-suggestions').innerHTML = [...suggestions].sort().map((topic) => `<option value="${escapeHTML(topic)}"></option>`).join('');

    const card = cardId ? state.cards.find((entry) => entry.id === cardId) : null;
    if (card) {
      $('#card-dialog-title').textContent = 'Edit flashcard';
      $('#save-card-button').innerHTML = `${icon('check')} Save changes`;
      $('#card-id').value = card.id;
      $('#card-topic').value = card.topic;
      $('#card-question').value = card.question;
      $('#card-answer').value = card.answer;
    } else {
      $('#card-dialog-title').textContent = 'Add a flashcard';
      $('#save-card-button').innerHTML = `${icon('plus')} Add to deck`;
      const selectedTopic = $('#card-topic-filter').value;
      if (selectedTopic && selectedTopic !== 'all') $('#card-topic').value = selectedTopic;
    }
    $('#card-dialog').showModal();
    window.setTimeout(() => $('#card-topic').focus(), 0);
  }

  function handleCardSubmit(event) {
    event.preventDefault();
    const topic = $('#card-topic').value.trim().replace(/\s+/g, ' ');
    const question = $('#card-question').value.trim();
    const answer = $('#card-answer').value.trim();
    const error = $('#card-form-error');
    $$('#card-form [aria-invalid="true"]').forEach((field) => field.removeAttribute('aria-invalid'));
    let invalidField = null;
    let message = '';
    if (!topic) {
      message = 'Give this card a subject or topic so you can find it later.';
      invalidField = $('#card-topic');
    } else if (!question) {
      message = 'Add a question or prompt for the front of the card.';
      invalidField = $('#card-question');
    } else if (!answer) {
      message = 'Add the answer you want to recall.';
      invalidField = $('#card-answer');
    } else if (topic.length > 100 || question.length > 1000 || answer.length > 2000) {
      message = 'This card is too long. Keep topics under 100 characters, questions under 1,000, and answers under 2,000.';
    }
    if (message) {
      error.textContent = message;
      if (invalidField) {
        invalidField.setAttribute('aria-invalid', 'true');
        invalidField.focus();
      }
      return;
    }

    const cardId = $('#card-id').value;
    if (cardId) {
      const card = state.cards.find((entry) => entry.id === cardId);
      if (!card) return;
      Object.assign(card, { topic, question, answer, updatedAt: new Date().toISOString() });
      showToast('Flashcard updated.');
    } else {
      const now = new Date().toISOString();
      state.cards.push({
        id: uid('card'), topic, question, answer,
        createdAt: now, updatedAt: now, dueAt: now,
        repetitions: 0, intervalDays: 0, correctCount: 0, missedCount: 0,
        lastResult: null, lastReviewedAt: null
      });
      showToast('Flashcard added to your deck.');
    }
    saveState();
    $('#card-dialog').close();
    renderAll();
  }

  function deleteCard(cardId) {
    const card = state.cards.find((entry) => entry.id === cardId);
    if (!card) return;
    const approved = window.confirm(`Delete this flashcard?\n\n“${card.question.slice(0, 120)}${card.question.length > 120 ? '…' : ''}”\n\nThis cannot be undone.`);
    if (!approved) return;
    state.cards = state.cards.filter((entry) => entry.id !== cardId);
    saveState();
    renderAll();
    showToast('Flashcard deleted.');
  }

  function dueLabel(card) {
    if (isCardDue(card)) return 'Due now';
    const dueDate = new Date(card.dueAt);
    const days = calendarDaysBetween(startOfToday(), dueDate);
    if (days <= 1) return 'Due tomorrow';
    if (days <= 14) return `Due in ${days} days`;
    return `Due ${new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(dueDate)}`;
  }

  function flashcardTemplate(card) {
    const reviews = (Number(card.correctCount) || 0) + (Number(card.missedCount) || 0);
    const due = isCardDue(card);
    return `<article class="flashcard-item" data-card-id="${escapeHTML(card.id)}">
      <div class="flashcard-item-top"><span class="topic-pill" title="${escapeHTML(card.topic)}">${escapeHTML(card.topic)}</span><span class="card-status ${due ? 'due' : 'scheduled'}">${escapeHTML(dueLabel(card))}</span></div>
      <h3 class="flashcard-question">${escapeHTML(card.question)}</h3>
      <details class="flashcard-answer"><summary>Show answer</summary><p>${escapeHTML(card.answer)}</p></details>
      <div class="flashcard-item-footer"><span>${reviews ? pluralize(reviews, 'review') : 'Not reviewed yet'}</span><div class="card-item-actions">
        <button class="icon-button" type="button" data-edit-card="${escapeHTML(card.id)}" aria-label="Edit card: ${escapeHTML(card.question.slice(0, 60))}" title="Edit card">${icon('edit')}</button>
        <button class="icon-button delete-card" type="button" data-delete-card="${escapeHTML(card.id)}" aria-label="Delete card: ${escapeHTML(card.question.slice(0, 60))}" title="Delete card">${icon('trash')}</button>
      </div></div>
    </article>`;
  }

  function renderFlashcardLibrary() {
    if (!state.cards.length) {
      $('#flashcard-list').innerHTML = '';
      $('#library-results').textContent = '';
      return;
    }
    const topicFilter = $('#card-topic-filter');
    const selectedTopic = cardTopics().includes(topicFilter.value) ? topicFilter.value : 'all';
    topicFilter.value = selectedTopic;
    const query = $('#card-search').value.trim().toLocaleLowerCase();
    const cards = state.cards.filter((card) => {
      const matchesTopic = selectedTopic === 'all' || card.topic === selectedTopic;
      const haystack = `${card.topic}\n${card.question}\n${card.answer}`.toLocaleLowerCase();
      return matchesTopic && (!query || haystack.includes(query));
    }).sort((a, b) => {
      const dueDifference = Number(isCardDue(b)) - Number(isCardDue(a));
      return dueDifference || String(b.createdAt).localeCompare(String(a.createdAt));
    });
    $('#library-results').textContent = `${cards.length} of ${pluralize(state.cards.length, 'card')}${selectedTopic !== 'all' ? ` in ${selectedTopic}` : ''}`;
    $('#flashcard-list').innerHTML = cards.length
      ? cards.map(flashcardTemplate).join('')
      : `<div class="library-no-results"><h3>No cards match this view</h3><p>Try another topic or clear your search.</p></div>`;
  }

  function renderFlashcards() {
    const hasCards = state.cards.length > 0;
    $('#flashcard-empty').hidden = hasCards;
    $('#flashcard-library').hidden = !hasCards;
    $('#start-quiz-button').disabled = !hasCards;
    const topics = cardTopics();
    const totalReviews = state.cards.reduce((sum, card) => sum + (Number(card.correctCount) || 0) + (Number(card.missedCount) || 0), 0);
    const totalCorrect = state.cards.reduce((sum, card) => sum + (Number(card.correctCount) || 0), 0);
    $('#card-stat-total').textContent = String(state.cards.length);
    $('#card-stat-topics').textContent = `Across ${pluralize(topics.length, 'topic')}`;
    $('#card-stat-due').textContent = String(state.cards.filter(isCardDue).length);
    $('#card-stat-recall').textContent = totalReviews ? `${Math.round((totalCorrect / totalReviews) * 100)}%` : '—';
    $('#card-stat-reviewed').textContent = totalReviews ? pluralize(totalReviews, 'answer', 'answers') : 'No reviews yet';

    const filter = $('#card-topic-filter');
    const selected = filter.value;
    filter.innerHTML = `<option value="all">All topics</option>${topics.map((topic) => `<option value="${escapeHTML(topic)}">${escapeHTML(topic)}</option>`).join('')}`;
    filter.value = topics.includes(selected) ? selected : 'all';
    renderFlashcardLibrary();
  }

  function weightedCardChoice(cards, excludedId) {
    const eligible = cards.length > 1 ? cards.filter((card) => card.id !== excludedId) : cards;
    const weighted = eligible.map((card) => ({
      card,
      weight: 1 + (Number(card.missedCount) || 0) * 2 + (card.lastResult === 'missed' ? 4 : 0) + (isCardDue(card) ? 1 : 0)
    }));
    const totalWeight = weighted.reduce((sum, entry) => sum + entry.weight, 0);
    let random = Math.random() * totalWeight;
    for (const entry of weighted) {
      random -= entry.weight;
      if (random <= 0) return entry.card;
    }
    return weighted[weighted.length - 1].card;
  }

  function startQuiz(topic = 'all', practiceAll = false) {
    const matchingCards = state.cards.filter((card) => topic === 'all' || card.topic === topic);
    if (!matchingCards.length) {
      showToast('Add a flashcard before starting a quiz.');
      return;
    }
    const dueCards = matchingCards.filter(isCardDue);
    const extraPractice = practiceAll || dueCards.length === 0;
    const initialCards = extraPractice ? matchingCards : dueCards;
    quizSession = {
      topic,
      extraPractice,
      initialCount: initialCards.length,
      remainingIds: initialCards.map((card) => card.id),
      currentId: null,
      answerVisible: false,
      reviewed: 0,
      correct: 0,
      missed: 0,
      presented: 0
    };
    $('#flashcard-home').hidden = true;
    $('#quiz-shell').hidden = false;
    $('#quiz-active').hidden = false;
    $('#quiz-complete').hidden = true;
    window.scrollTo({ top: 0, behavior: 'auto' });
    if (extraPractice && !practiceAll) showToast('You’re all caught up—starting an extra practice session.');
    showNextCard();
    $('#quiz-title').focus({ preventScroll: true });
  }

  function showNextCard() {
    if (!quizSession) return;
    if (!quizSession.remainingIds.length) {
      completeQuiz();
      return;
    }
    const remainingCards = quizSession.remainingIds.map((id) => state.cards.find((card) => card.id === id)).filter(Boolean);
    if (!remainingCards.length) {
      completeQuiz();
      return;
    }
    const card = weightedCardChoice(remainingCards, quizSession.currentId);
    quizSession.currentId = card.id;
    quizSession.answerVisible = false;
    quizSession.presented += 1;
    $('#quiz-card-topic').textContent = card.topic;
    $('#quiz-card-topic').setAttribute('title', card.topic);
    $('#quiz-card-number').textContent = `Card ${String(quizSession.presented).padStart(2, '0')}`;
    $('#quiz-question').textContent = card.question;
    $('#quiz-answer').textContent = card.answer;
    $('#quiz-answer-wrap').hidden = true;
    $('#reveal-answer-button').hidden = false;
    $('#answer-controls').hidden = true;
    $('#quiz-card-hint').innerHTML = `${icon('cards')} Take a moment to recall`;
    $('.keyboard-hint').innerHTML = 'Press <kbd>Space</kbd> to reveal';
    updateQuizProgress();
  }

  function updateQuizProgress() {
    if (!quizSession) return;
    $('#quiz-count').textContent = `${pluralize(quizSession.reviewed, 'answer', 'answers')}`;
    const percent = quizSession.initialCount
      ? Math.round(((quizSession.initialCount - quizSession.remainingIds.length) / quizSession.initialCount) * 100)
      : 0;
    $('#quiz-session-progress').style.width = `${Math.min(100, percent)}%`;
  }

  function revealAnswer() {
    if (!quizSession || !quizSession.currentId || quizSession.answerVisible) return;
    quizSession.answerVisible = true;
    $('#quiz-answer-wrap').hidden = false;
    $('#reveal-answer-button').hidden = true;
    $('#answer-controls').hidden = false;
    $('#quiz-card-hint').innerHTML = `${icon('bolt')} Honest recall makes learning stick`;
    $('.keyboard-hint').innerHTML = '<kbd>1</kbd> Missed it · <kbd>2</kbd> Got it';
    $('#mark-correct-button').focus({ preventScroll: true });
  }

  function gradeCurrentCard(result) {
    if (!quizSession || !quizSession.currentId || !quizSession.answerVisible) return;
    const card = state.cards.find((entry) => entry.id === quizSession.currentId);
    if (!card) return;
    const correct = result === 'correct';
    const previousRepetitions = Number(card.repetitions) || 0;
    card.lastReviewedAt = new Date().toISOString();
    card.lastResult = correct ? 'correct' : 'missed';
    if (correct) {
      const intervals = [1, 3, 7, 14, 30, 60];
      const interval = intervals[Math.min(previousRepetitions, intervals.length - 1)];
      card.repetitions = previousRepetitions + 1;
      card.intervalDays = interval;
      card.correctCount = (Number(card.correctCount) || 0) + 1;
      card.dueAt = new Date(Date.now() + interval * 86400000).toISOString();
      quizSession.remainingIds = quizSession.remainingIds.filter((id) => id !== card.id);
      quizSession.correct += 1;
    } else {
      // A miss is due immediately and receives extra weight in the random queue.
      card.repetitions = 0;
      card.intervalDays = 0;
      card.missedCount = (Number(card.missedCount) || 0) + 1;
      card.dueAt = new Date().toISOString();
      quizSession.missed += 1;
    }
    quizSession.reviewed += 1;
    saveState();
    showNextCard();
    if (quizSession && quizSession.currentId) $('#reveal-answer-button').focus({ preventScroll: true });
  }

  function completeQuiz() {
    if (!quizSession) return;
    quizSession.currentId = null;
    $('#quiz-active').hidden = true;
    $('#quiz-complete').hidden = false;
    $('#quiz-session-progress').style.width = '100%';
    $('#quiz-result-total').textContent = String(quizSession.reviewed);
    $('#quiz-result-correct').textContent = String(quizSession.correct);
    $('#quiz-result-missed').textContent = String(quizSession.missed);
    $('#quiz-complete-copy').textContent = quizSession.missed
      ? `${pluralize(quizSession.missed, 'answer', 'answers')} needed another look. Your review history has been saved, and future sessions will prioritize the cards you find hardest.`
      : 'A clean round of active recall. Your next reviews are scheduled to help the learning stick.';
    $('#return-to-deck-button').focus({ preventScroll: true });
  }

  function endQuiz() {
    const reviewed = quizSession ? quizSession.reviewed : 0;
    quizSession = null;
    $('#quiz-shell').hidden = true;
    $('#flashcard-home').hidden = false;
    renderAll();
    $('#flashcards-title').focus({ preventScroll: true });
    if (reviewed) showToast('Session ended. Your review progress is saved.');
  }

  function bindFlashcardEvents() {
    $('#add-card-button').addEventListener('click', () => openCardDialog());
    $('#empty-add-card-button').addEventListener('click', () => openCardDialog());
    $('#card-form').addEventListener('submit', handleCardSubmit);
    $('#card-form').addEventListener('input', () => { $('#card-form-error').textContent = ''; });
    $$('[data-close-dialog]').forEach((button) => {
      button.addEventListener('click', () => {
        const dialog = document.getElementById(button.dataset.closeDialog);
        if (dialog) dialog.close();
      });
    });
    $('#flashcard-list').addEventListener('click', (event) => {
      const editButton = event.target.closest('[data-edit-card]');
      const deleteButton = event.target.closest('[data-delete-card]');
      if (editButton) openCardDialog(editButton.dataset.editCard);
      if (deleteButton) deleteCard(deleteButton.dataset.deleteCard);
    });
    $('#card-search').addEventListener('input', renderFlashcardLibrary);
    $('#card-topic-filter').addEventListener('change', renderFlashcardLibrary);
    $('#start-quiz-button').addEventListener('click', () => startQuiz($('#card-topic-filter').value));
    $('#reveal-answer-button').addEventListener('click', revealAnswer);
    $('#mark-missed-button').addEventListener('click', () => gradeCurrentCard('missed'));
    $('#mark-correct-button').addEventListener('click', () => gradeCurrentCard('correct'));
    $('#end-quiz-button').addEventListener('click', endQuiz);
    $('#return-to-deck-button').addEventListener('click', endQuiz);
    $('#practice-again-button').addEventListener('click', () => {
      if (quizSession) startQuiz(quizSession.topic, true);
    });
    document.addEventListener('keydown', (event) => {
      if (!quizSession || !quizSession.currentId || currentView() !== 'flashcards') return;
      if (event.altKey || event.ctrlKey || event.metaKey || $('dialog[open]')) return;
      const target = event.target;
      if (target.matches('input, textarea, select') || target.isContentEditable) return;
      if (event.code === 'Space' && !quizSession.answerVisible) {
        // Let focused controls keep their native Space behavior (including End session).
        if (target.closest('button, a, summary')) return;
        event.preventDefault();
        revealAnswer();
      } else if (event.key === '1' && quizSession.answerVisible) {
        event.preventDefault();
        gradeCurrentCard('missed');
      } else if (event.key === '2' && quizSession.answerVisible) {
        event.preventDefault();
        gradeCurrentCard('correct');
      }
    });
  }

  // ---------------------------------------------------------------------------
  // JSON backup and restore
  // ---------------------------------------------------------------------------

  function exportData() {
    const backup = {
      ...state,
      app: 'StudyDeck',
      version: SCHEMA_VERSION,
      exportedAt: new Date().toISOString()
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `studydeck-backup-${toISODate(startOfToday())}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('Backup downloaded. Keep it somewhere safe.');
  }

  function importError(message) {
    throw new Error(message);
  }

  function validISOString(value, fallback) {
    return typeof value === 'string' && Number.isFinite(new Date(value).getTime()) ? value : fallback;
  }

  function uniqueImportedId(value, prefix, usedIds) {
    let id = typeof value === 'string' && value.length <= 150 ? value : '';
    if (!id || usedIds.has(id)) id = uid(prefix);
    usedIds.add(id);
    return id;
  }

  function normalizeImportedState(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) importError('This file does not contain a StudyDeck backup.');
    if (data.version !== SCHEMA_VERSION) importError('This backup version is not supported. Choose a StudyDeck version 1 backup.');
    if (!Array.isArray(data.topics) || !Array.isArray(data.plan) || !Array.isArray(data.cards)) {
      importError('The backup is missing plan or flashcard data.');
    }
    if (data.topics.length > 500 || data.plan.length > 4000 || data.cards.length > 5000) {
      importError('This backup is too large to import safely.');
    }
    if (typeof data.examDate !== 'string' || (data.examDate && !parseLocalDate(data.examDate))) {
      importError('The backup contains an invalid exam date.');
    }
    if (data.plan.length && !data.examDate) importError('A scheduled plan must include an exam date.');

    const clean = createDefaultState();
    clean.examDate = data.examDate;
    clean.createdAt = validISOString(data.createdAt, clean.createdAt);
    clean.updatedAt = validISOString(data.updatedAt, null);
    const theme = data.settings && data.settings.theme;
    clean.settings.theme = ['light', 'dark', 'system'].includes(theme) ? theme : 'system';

    const topicIds = new Set();
    clean.topics = data.topics.map((topic) => {
      if (!topic || typeof topic.title !== 'string' || !topic.title.trim() || topic.title.length > 1000) {
        importError('One of the topics in this backup is invalid.');
      }
      return {
        id: uniqueImportedId(topic.id, 'topic', topicIds),
        subject: typeof topic.subject === 'string' && topic.subject.trim() ? topic.subject.trim().slice(0, 200) : 'General',
        title: topic.title.trim()
      };
    });

    const dayIds = new Set();
    const taskIds = new Set();
    clean.plan = data.plan.map((day) => {
      if (!day || !parseLocalDate(day.date) || !['study', 'revision', 'mock'].includes(day.kind) || !Array.isArray(day.items) || !day.items.length || day.items.length > 500) {
        importError('One of the schedule days in this backup is invalid.');
      }
      return {
        id: uniqueImportedId(day.id, 'day', dayIds),
        date: day.date,
        kind: day.kind,
        items: day.items.map((item) => {
          if (!item || typeof item.title !== 'string' || !item.title.trim() || item.title.length > 1200) {
            importError('One of the checklist tasks in this backup is invalid.');
          }
          const minutes = Number(item.minutes);
          if (!Number.isFinite(minutes) || minutes < 0 || minutes > 1440) importError('A checklist task has an invalid duration.');
          return {
            id: uniqueImportedId(item.id, 'task', taskIds),
            topicId: typeof item.topicId === 'string' ? item.topicId : null,
            subject: typeof item.subject === 'string' ? item.subject.slice(0, 200) : 'General',
            title: item.title.trim(),
            type: typeof item.type === 'string' ? item.type.slice(0, 40) : 'topic',
            minutes: Math.round(minutes),
            done: item.done === true
          };
        })
      };
    });

    const cardIds = new Set();
    const now = new Date().toISOString();
    clean.cards = data.cards.map((card) => {
      if (!card || typeof card.topic !== 'string' || !card.topic.trim() || card.topic.length > 100
        || typeof card.question !== 'string' || !card.question.trim() || card.question.length > 1000
        || typeof card.answer !== 'string' || !card.answer.trim() || card.answer.length > 2000) {
        importError('One of the flashcards in this backup is invalid.');
      }
      const nonNegative = (value) => Number.isFinite(Number(value)) ? Math.max(0, Math.floor(Number(value))) : 0;
      return {
        id: uniqueImportedId(card.id, 'card', cardIds),
        topic: card.topic.trim(),
        question: card.question.trim(),
        answer: card.answer.trim(),
        createdAt: validISOString(card.createdAt, now),
        updatedAt: validISOString(card.updatedAt, now),
        dueAt: validISOString(card.dueAt, now),
        repetitions: nonNegative(card.repetitions),
        intervalDays: nonNegative(card.intervalDays),
        correctCount: nonNegative(card.correctCount),
        missedCount: nonNegative(card.missedCount),
        lastResult: ['correct', 'missed'].includes(card.lastResult) ? card.lastResult : null,
        lastReviewedAt: validISOString(card.lastReviewedAt, null)
      };
    });

    const config = data.planConfig && typeof data.planConfig === 'object' ? data.planConfig : {};
    const dailyHours = Number(config.dailyHours);
    clean.planConfig = {
      dailyHours: Number.isFinite(dailyHours) && dailyHours >= 0.5 && dailyHours <= 16 ? dailyHours : 3,
      totalDays: clean.plan.length,
      revisionDays: clean.plan.filter((day) => day.kind !== 'study').length,
      generatedAt: validISOString(config.generatedAt, null)
    };
    return clean;
  }

  function resetImportPicker() {
    pendingImport = null;
    $('#import-file').value = '';
    $('#import-file-label').textContent = 'Choose a JSON file';
    $('#import-data-button').disabled = true;
    $('#import-error').textContent = '';
  }

  async function handleImportFile() {
    const file = $('#import-file').files[0];
    resetImportPicker();
    if (!file) return;
    $('#import-file-label').textContent = file.name;
    if (file.size > 5 * 1024 * 1024) {
      $('#import-error').textContent = 'Choose a JSON backup smaller than 5 MB.';
      return;
    }
    try {
      const text = await file.text();
      pendingImport = normalizeImportedState(JSON.parse(text));
      $('#import-data-button').disabled = false;
      $('#import-error').textContent = '';
    } catch (error) {
      pendingImport = null;
      $('#import-data-button').disabled = true;
      $('#import-error').textContent = error instanceof SyntaxError
        ? 'This is not valid JSON. Choose an unedited StudyDeck backup file.'
        : error.message;
    }
  }

  function importData() {
    if (!pendingImport) return;
    const approved = window.confirm('Import this backup and replace all StudyDeck data currently saved in this browser? This cannot be undone.');
    if (!approved) return;
    const previousState = state;
    if (quizSession) endQuiz();
    state = pendingImport;
    pendingImport = null;
    if (!saveState()) {
      state = previousState;
      return;
    }
    $('#data-dialog').close();
    renderAll();
    if (currentView() !== 'dashboard') window.location.hash = 'dashboard';
    else renderNavigation(true);
    showToast('Backup imported successfully. Welcome back.');
  }

  function bindDataEvents() {
    $('#open-data-dialog').addEventListener('click', () => {
      resetImportPicker();
      $('#data-dialog').showModal();
    });
    $('#data-dialog').addEventListener('close', resetImportPicker);
    $('#export-data-button').addEventListener('click', exportData);
    $('#import-file').addEventListener('change', handleImportFile);
    $('#import-data-button').addEventListener('click', importData);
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
      if (state.cards.length) startQuiz('all');
      else showToast('Add your first flashcard, then come back for a quiz.');
    };
    $('#dashboard-quiz-cta').addEventListener('click', openDeck);
    $('#review-quiz-cta').addEventListener('click', openDeck);

    window.addEventListener('storage', (event) => {
      if (event.key !== STORAGE_KEY) return;
      if (quizSession) endQuiz();
      state = loadState();
      renderAll();
    });
  }

  function init() {
    $('#exam-date').min = toISODate(addDays(startOfToday(), 1));
    $('#today-date-chip').textContent = formatDate(toISODate(startOfToday()), { weekday: 'short', year: undefined });
    bindShellEvents();
    bindPlanEvents();
    bindFlashcardEvents();
    bindDataEvents();
    renderNavigation();
    renderAll();
    window.clearInterval(countdownTimer);
    countdownTimer = window.setInterval(updateCountdown, 1000);
  }

  init();
}());
