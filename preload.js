const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('utils', {
  formatTime: () => {
    const days = ['日','一','二','三','四','五','六'];
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth()+1).padStart(2,'0');
    const d = String(now.getDate()).padStart(2,'0');
    const day = days[now.getDay()];
    const hh = String(now.getHours()).padStart(2,'0');
    const mm = String(now.getMinutes()).padStart(2,'0');
    const ss = String(now.getSeconds()).padStart(2,'0');
    return { line1: `${y}/${m}/${d} 周${day}`, line2: `${hh}:${mm}:${ss}` };
  },
  getSettingsMode: () => ipcRenderer.invoke('get-settings-mode'),
  onFocusSettingsPage: (callback) => {
    ipcRenderer.on('focus-settings-page', () => callback());
  },
  getInstantMode: () => ipcRenderer.invoke('get-instant-mode'),
  // 设置页「预览锁屏」：进入 15 秒全屏预览，倒计时结束自动返回设置页
  startLockPreview: (seconds) => ipcRenderer.invoke('start-lock-preview', seconds),
  stopLockPreview: () => ipcRenderer.invoke('stop-lock-preview'),
  onLockPreviewState: (callback) => {
    ipcRenderer.on('lock-preview-state', (event, state) => callback(state));
  },
  getQuickStartMode: () => ipcRenderer.invoke('get-quick-start-mode'),
  closeOverlay: () => ipcRenderer.send('close-overlay'),
  getSoundCovers: () => ipcRenderer.invoke('get-sound-covers'),
  setSoundCover: (type) => ipcRenderer.invoke('set-sound-cover', type),
  clearSoundCover: (type) => ipcRenderer.invoke('clear-sound-cover', type),
  getCustomSounds: () => ipcRenderer.invoke('get-custom-sounds'),
  addCustomSounds: () => ipcRenderer.invoke('add-custom-sounds'),
  removeCustomSound: (id) => ipcRenderer.invoke('remove-custom-sound', id),
  toggleAutoLaunch: () => ipcRenderer.invoke('toggle-auto-launch'),
  getAutoLaunchStatus: () => ipcRenderer.invoke('get-auto-launch-status'),
  switchSite: (target) => ipcRenderer.invoke('switch-site', target),
  setSiteView: (active) => ipcRenderer.invoke('set-site-view', active),
  setSitePanelBounds: (rect) => ipcRenderer.invoke('set-site-panel-bounds', rect),
  setLayoutMode: (mode) => ipcRenderer.invoke('set-layout-mode', mode),
  toggleAlwaysOnTop: () => ipcRenderer.invoke('toggle-always-on-top'),
  getAlwaysOnTop: () => ipcRenderer.invoke('get-always-on-top'),
  setAlwaysOnTop: (enabled) => ipcRenderer.invoke('set-always-on-top', enabled),
  getVerifyCodeQuota: () => ipcRenderer.invoke('get-verify-code-quota'),
  consumeVerifyCode: () => ipcRenderer.invoke('consume-verify-code'),
  toggleSiteLock: () => ipcRenderer.invoke('toggle-site-lock'),
  getSiteLock: () => ipcRenderer.invoke('get-site-lock'),
  onSiteLockChanged: (callback) => {
    ipcRenderer.on('site-lock-changed', (event, active) => callback(active));
  },
  onSiteLockBlocked: (callback) => {
    ipcRenderer.on('site-lock-blocked', (event, data) => callback(data));
  },
  getSites: () => ipcRenderer.invoke('get-sites'),
  getCurrentSite: () => ipcRenderer.invoke('get-current-site'),
  onSiteChanged: (callback) => {
    ipcRenderer.on('site-changed', (event, name) => callback(name));
  },
  onAlwaysOnTopChanged: (callback) => {
    ipcRenderer.on('always-on-top-changed', (event, enabled) => callback(enabled));
  },
  onCooldownStatus: (callback) => {
    ipcRenderer.on('cooldown-status', (event, seconds) => callback(seconds));
  },
  showExtendDialog: () => ipcRenderer.invoke('show-extend-dialog'),
  extendLock: (minutes) => ipcRenderer.send('extend-lock', minutes),
  onExtendedStatus: (callback) => {
    ipcRenderer.on('extended-status', (event, seconds) => callback(seconds));
  },

  // AI
  isApiConfigured: () => ipcRenderer.invoke('get-api-configured'),
  chatWithAgent: (messages) => ipcRenderer.invoke('deepseek-chat', messages),
  abortChat: () => ipcRenderer.send('deepseek-abort'),
  onChatChunk: (callback) => {
    ipcRenderer.on('chat-chunk', (event, chunk) => callback(chunk));
  },
  onChatReasoningChunk: (callback) => {
    ipcRenderer.on('chat-reasoning-chunk', (event, chunk) => callback(chunk));
  },
  onChatDone: (callback) => {
    ipcRenderer.on('chat-done', () => callback());
  },
  onChatError: (callback) => {
    ipcRenderer.on('chat-error', (event, error) => callback(error));
  },
  onChatToolResult: (callback) => {
    ipcRenderer.on('chat-tool-result', (event, data) => callback(data));
  },
  onChatWebSearch: (callback) => {
    ipcRenderer.on('chat-web-search', (event, data) => callback(data));
  },
  onChatWebSearchDone: (callback) => {
    ipcRenderer.on('chat-web-search-done', () => callback());
  },
  onToggleAgent: (callback) => {
    ipcRenderer.on('toggle-agent', () => callback());
  },
  onCaptureScreenshotTrigger: (callback) => {
    ipcRenderer.on('trigger-capture-screenshot', () => callback());
  },
  onAddTodo: (callback) => {
    ipcRenderer.on('add-todo', (event, text) => callback(text));
  },

  // 文件
  openFileDialog: () => ipcRenderer.invoke('open-file-dialog'),
  parseFile: (filePath) => ipcRenderer.invoke('parse-file', filePath),
  // 读取图片为 data URL（base64 内联），供 DeepSeek Vision 多模态调用
  readImageDataUrl: (filePath) => ipcRenderer.invoke('read-image-data-url', filePath),
  saveFile: (content, defaultName) => ipcRenderer.invoke('save-file', content, defaultName),
  importUserScript: () => ipcRenderer.invoke('import-user-script-dialog'),
  importUserStyle: () => ipcRenderer.invoke('import-user-style-dialog'),
  installExtension: () => ipcRenderer.invoke('install-extension-dialog'),
  installExtensionDir: () => ipcRenderer.invoke('install-extension-dir-dialog'),
  reloadExtensions: () => ipcRenderer.invoke('reload-extensions'),
  toggleExtension: (sourcePath, enabled) => ipcRenderer.invoke('toggle-extension', sourcePath, enabled),
  toggleUserScript: (scriptId, enabled) => ipcRenderer.invoke('toggle-user-script', scriptId, enabled),
  getExtensionStatus: () => ipcRenderer.invoke('get-extension-status'),
  openExtensionUi: (extensionId, preferredPage) => ipcRenderer.invoke('open-extension-ui', extensionId, preferredPage),
  listUserStylesMeta: () => ipcRenderer.invoke('list-user-styles-meta'),
  getUserStyleDetail: (styleId) => ipcRenderer.invoke('get-user-style-detail', styleId),
  saveUserStyleOverrides: (styleId, patch) => ipcRenderer.invoke('save-user-style-overrides', styleId, patch),
  toggleUserStyle: (styleId, enabled) => ipcRenderer.invoke('toggle-user-style', styleId, enabled),
  deleteUserStyle: (styleId) => ipcRenderer.invoke('delete-user-style', styleId),
  reloadUserStyles: () => ipcRenderer.invoke('reload-user-styles'),
  previewUserStyleCss: (styleId, overrideValues) => ipcRenderer.invoke('preview-user-style-css', styleId, overrideValues),

  // 文件查看
  getFileViewConfig: () => ipcRenderer.invoke('get-file-view-config'),
  pickFileViewDirs: () => ipcRenderer.invoke('pick-file-view-dirs'),
  removeFileViewDir: (dir) => ipcRenderer.invoke('remove-file-view-dir', dir),
  scanFileView: () => ipcRenderer.invoke('scan-file-view'),
  readFileText: (filePath) => ipcRenderer.invoke('read-file-text', filePath),
  openFilesDir: () => ipcRenderer.invoke('open-files-dir'),
  importFilesToFilesDir: () => ipcRenderer.invoke('import-files-to-files-dir'),
  // 遮罩内置截屏：截取 overlay 窗口并保存到 files 目录，返回 {success, path, fileName}
  captureScreenshot: () => ipcRenderer.invoke('capture-screenshot'),
  pickFilesToAttach: () => ipcRenderer.invoke('pick-files-to-attach'),
  importSelectedFiles: (filePaths) => ipcRenderer.invoke('import-selected-files', filePaths),
  deleteUploadedFile: (filePath) => ipcRenderer.invoke('delete-uploaded-file', filePath),
  exportFiles: (filePaths) => ipcRenderer.invoke('export-selected-files', filePaths),

  // To-Do
  loadTodos: (dateStr) => ipcRenderer.invoke('load-todos', dateStr),
  saveTodos: (dateStr, todos) => ipcRenderer.invoke('save-todos', dateStr, todos),

  // 每日任务
  getDailyTasks: () => ipcRenderer.invoke('get-daily-tasks'),
  toggleDailyTask: (taskId) => ipcRenderer.invoke('toggle-daily-task', taskId),
  setDailyTask: (taskId, completed) => ipcRenderer.invoke('set-daily-task', taskId, completed),
  onDailyTaskUpdated: (callback) => {
    ipcRenderer.on('daily-task-updated', (event, data) => callback(data));
  },
  onDailyTaskStarted: (callback) => {
    ipcRenderer.on('daily-task-started', (event, data) => callback(data));
  },
  onDailyTaskBlocking: (callback) => {
    ipcRenderer.on('daily-task-blocking', (event, data) => callback(data));
  },
  onDailyTaskUnblocked: (callback) => {
    ipcRenderer.on('daily-task-unblocked', (event, data) => callback(data));
  },

  // 倒计时
  setTimer: (seconds, label, taskId) => ipcRenderer.send('set-timer', seconds, label, taskId || null),
  getTimerState: () => ipcRenderer.invoke('get-timer-state'),
  cancelTimer: () => ipcRenderer.invoke('cancel-timer'),
  onTimerStarted: (callback) => {
    ipcRenderer.on('timer-started', (event, data) => callback(data));
  },
  onTimerCancelled: (callback) => {
    ipcRenderer.on('timer-cancelled', (event, data) => callback(data));
  },
  onTimerDone: (callback) => {
    ipcRenderer.on('timer-done', (event, data) => callback(data));
  },

  // 番茄钟 / 专注统计
  getPomodoroState: () => ipcRenderer.invoke('get-pomodoro-state'),
  getFocusStats: () => ipcRenderer.invoke('get-focus-stats'),
  startPomodoro: () => ipcRenderer.invoke('pomodoro-start'),
  pausePomodoro: () => ipcRenderer.invoke('pomodoro-pause'),
  resetPomodoro: () => ipcRenderer.invoke('pomodoro-reset'),
  onPomodoroStatus: (callback) => {
    ipcRenderer.on('pomodoro-status', (event, data) => callback(data));
  },
  onPomodoroComplete: (callback) => {
    ipcRenderer.on('pomodoro-complete', (event, data) => callback(data));
  },
  onAmbientSoundCommand: (callback) => {
    ipcRenderer.on('ambient-sound-command', (event, data) => callback(data));
  },
  syncAmbientState: (state) => ipcRenderer.invoke('sync-ambient-state', state),
  onLayoutModeChanged: (callback) => {
    ipcRenderer.on('layout-mode-changed', (event, mode) => callback(mode));
  },
  onTodosChanged: (callback) => {
    ipcRenderer.on('todos-changed', () => callback());
  },

  // 格言
  getQuotes: () => ipcRenderer.invoke('get-quotes'),

  // 声音资源
  getSoundAssets: () => ipcRenderer.invoke('get-sound-assets'),
  // 遮罩材质切换（有封面背景时透明，无背景时 Acrylic）
  setOverlayMaterial: (material) => ipcRenderer.invoke('set-overlay-material', material),

  // 锁定 / 番茄钟设置
  getFocusSettings: () => ipcRenderer.invoke('get-focus-settings'),
  saveFocusSettings: (settings) => ipcRenderer.invoke('save-focus-settings', settings),

  // 通知样式偏好（主进程持久化，跨会话保留）
  getNotifPrefs: () => ipcRenderer.invoke('get-notif-prefs'),
  setNotifPrefs: (prefs) => ipcRenderer.invoke('set-notif-prefs', prefs),

  // 专注报告 / 网站统计 / 快捷键
  getFocusReport: (days) => ipcRenderer.invoke('get-focus-report', days),
  getSiteStats: () => ipcRenderer.invoke('get-site-stats'),
  getShortcuts: () => ipcRenderer.invoke('get-shortcuts'),
  saveShortcuts: (shortcuts) => ipcRenderer.invoke('save-shortcuts', shortcuts),
  setShortcutCapturing: (capturing) => ipcRenderer.send('set-shortcut-capturing', capturing),

  // 遮罩内编辑 config.js
  getConfigForEdit: () => ipcRenderer.invoke('get-config-for-edit'),
  saveConfigFromEdit: (cfg) => ipcRenderer.invoke('save-config-from-edit', cfg),

  // 手机联动（局域网 · Android 端 FocusLocker）
  getPhoneLinkStatus: () => ipcRenderer.invoke('phone-link:status'),
  testPhoneLink: (cfg) => ipcRenderer.invoke('phone-link:test', cfg),
  syncPhoneRules: () => ipcRenderer.invoke('phone-link:sync-rules'),
  pullPhoneRules: () => ipcRenderer.invoke('phone-link:pull-rules'),
  onPhoneLinkStatus: (callback) => {
    ipcRenderer.on('phone-link-status', (event, snapshot) => callback(snapshot));
  },
  lockPhoneNow: (opts) => ipcRenderer.invoke('phone-link:lock-phone', opts),
  unlockPhoneNow: () => ipcRenderer.invoke('phone-link:unlock-phone'),
  quickLockPc: () => ipcRenderer.invoke('phone-link:quick-lock-pc'),
  pushPhoneWallpaper: () => ipcRenderer.invoke('phone-link:push-wallpaper'),
  pullPhoneWallpaper: () => ipcRenderer.invoke('phone-link:pull-wallpaper'),
  pullPhoneReport: (opts) => ipcRenderer.invoke('phone-link:pull-report', opts),
  runPhoneAutoSyncNow: () => ipcRenderer.invoke('phone-link:autosync-now'),

  // 电脑锁屏壁纸（位于环境音封面层之下；图片/渐变）
  getLockWallpaper: () => ipcRenderer.invoke('get-lock-wallpaper'),
  pickLockWallpaper: () => ipcRenderer.invoke('pick-lock-wallpaper'),
  clearLockWallpaper: () => ipcRenderer.invoke('clear-lock-wallpaper'),
  onLockWallpaperChanged: (callback) => {
    ipcRenderer.on('lock-wallpaper-changed', (event, wp) => callback(wp));
  },

  // 数据备份 / 导入
  exportAllData: (opts) => ipcRenderer.invoke('export-all-data', opts),
  importAllData: () => ipcRenderer.invoke('import-all-data'),

  // 强化锁定：紧急退出
  requestEmergencyExit: () => ipcRenderer.invoke('request-emergency-exit'),
  onEmergencyBlocked: (callback) => {
    ipcRenderer.on('emergency-blocked', (event, data) => callback(data));
  },
  // 关闭被拦截（Alt+F4 等）时主进程下发遮罩内提示
  onCloseBlocked: (callback) => {
    ipcRenderer.on('close-blocked', (event, data) => callback(data));
  },
  // 遮罩内尝试打开外部链接被拦截（防止跳转 GitHub 等导致无法退出）
  onExternalLinkBlocked: (callback) => {
    ipcRenderer.on('external-link-blocked', (event, url) => callback(url));
  },

  // 快速启动模式状态
  onQuickStartStatus: (callback) => {
    ipcRenderer.on('quick-start-status', (event, enabled) => callback(enabled));
  }
});
