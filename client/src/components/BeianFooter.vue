<template>
  <div class="beian-footer">
    <a
      href="https://beian.miit.gov.cn/"
      target="_blank"
      rel="noopener noreferrer"
      class="beian-link"
    >粤ICP备XXXXXXXX号</a>
    <a
      href="https://www.beian.gov.cn/"
      target="_blank"
      rel="noopener noreferrer"
      class="beian-link"
    >
      <svg class="beian-shield" viewBox="0 0 20 22" xmlns="http://www.w3.org/2000/svg">
        <path d="M10 0L0 4v6c0 5.5 4.2 10.7 10 12 5.8-1.3 10-6.5 10-12V4L10 0z" fill="#1565C0"/>
        <path d="M10 2L2 5.5V10c0 4.5 3.4 8.7 8 9.9 4.6-1.2 8-5.4 8-9.9V5.5L10 2z" fill="#1976D2"/>
        <path d="M8.5 14.5l-3-3 1.1-1.1 1.9 1.9 4.4-4.4 1.1 1.1-5.5 5.5z" fill="#FFFFFF"/>
      </svg>
      公网安备XXXXXXXXXXXXXX号
    </a>
  </div>
</template>

<style scoped>
.beian-footer {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  align-items: center;
  gap: 6px 20px;
  padding: 12px 16px 16px;
  font-size: 11px;
  color: var(--text-faint, #BEBEBB);
}
.beian-link {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: inherit;
  text-decoration: none;
  white-space: nowrap;
}
.beian-link:hover {
  color: var(--text-muted, #999);
}
.beian-shield {
  width: 14px;
  height: 15px;
  flex-shrink: 0;
  vertical-align: middle;
}
@media (max-width: 480px) {
  .beian-footer {
    flex-direction: column;
    gap: 6px;
  }
}
</style>
