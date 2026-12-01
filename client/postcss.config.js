/**
 * CSS 兼容性降级。
 *
 * 两个真实隐患：
 *   · color-mix() 在项目里用了 44 处，而 Safari 16.2 / Chrome 111 以下完全不支持 ——
 *     微信与国产浏览器的旧内核、以及 iOS 16 以下设备上，颜色会直接失效（透明或回退
 *     到默认色），界面观感崩坏。@csstools/postcss-color-mix-function 在**构建期**把
 *     color-mix(in srgb, A 25%, B) 算成等价的静态色值，运行时不依赖该特性。
 *   · backdrop-filter 等属性在 Safari 需要 -webkit- 前缀，autoprefixer 按 browserslist
 *     自动补齐。
 */
export default {
  plugins: {
    '@csstools/postcss-color-mix-function': {},
    autoprefixer: {},
  },
}
