<template>
  <footer class="beian-footer" aria-label="网站备案信息">
    <a
      href="https://beian.miit.gov.cn/"
      target="_blank"
      rel="noopener noreferrer"
      class="beian-link"
    >
      冀ICP备2026010167号-1
    </a>
    <span class="beian-divider" aria-hidden="true"></span>
    <a
      href="https://beian.mps.gov.cn/#/query/webSearch"
      target="_blank"
      rel="noopener noreferrer"
      class="beian-link gongan-link"
    >
      <img
        src="/beian-gongan.png"
        alt="公安备案图标"
        class="beian-shield"
      />
      冀公网安备13040302001739号
    </a>
  </footer>
</template>

<style scoped>
.beian-footer {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  align-items: center;
  gap: 8px 22px;
  padding: 14px 16px 18px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--text-faint, #bdb8b2);
}

.beian-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: inherit;
  text-decoration: none;
  white-space: nowrap;
  transition: color 0.18s ease, transform 0.18s ease;
}

.beian-link:hover {
  color: var(--text-muted, #978b80);
  transform: translateY(-1px);
}

.beian-divider {
  width: 1px;
  height: 12px;
  background: currentColor;
  border-radius: 999px;
  opacity: 0.6;
}

.gongan-link {
  letter-spacing: 0.1px;
}

.beian-shield {
  width: 18px;
  height: 18px;
  flex-shrink: 0;
  object-fit: contain;
}

@media (max-width: 520px) {
  .beian-footer {
    flex-direction: column;
    gap: 6px;
    padding-bottom: 16px;
    font-size: 11px;
  }

  .beian-link {
    white-space: normal;
    justify-content: center;
    text-align: center;
  }

  .beian-divider {
    display: none;
  }
}
</style>
