<script setup>
import { ref } from 'vue'

const stdOpen = ref({ academic: true, moral: false, physical: false, notes: false })
</script>

<template>
  <div class="standards-view">
    <div class="std-head">
      <div class="std-title">评分标准</div>
      <div class="std-hint">综合测评计分办法（2024版试行）· 邯郸学院信息工程学院</div>
    </div>
    <div class="std-divider"></div>
    <div class="std-body">
      <section class="std-section">
        <div class="std-section-head" style="cursor:default">
          <div class="std-l1">总分构成（100分）</div>
        </div>
        <div class="std-section-body">
          <table class="std-table">
            <thead><tr><th>类别</th><th>分值</th><th>说明</th></tr></thead>
            <tbody>
              <tr><td>学习成绩</td><td>60分</td><td>专业成绩50分 + 专业技能10分</td></tr>
              <tr><td>思想道德素质</td><td>25分</td><td>基础分8分 + 实践17分</td></tr>
              <tr><td>体美劳素质</td><td>15分</td><td>实践15分（无基础分）</td></tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="std-section">
        <div class="std-section-head" @click="stdOpen.academic = !stdOpen.academic">
          <div class="std-l1">学习成绩（60分）</div>
          <span class="std-section-toggle" :class="{ open: stdOpen.academic }">▾</span>
        </div>
        <Transition name="std-body">
          <div class="std-section-body" v-show="stdOpen.academic">
            <div class="std-l2">专业成绩（50分）</div>
            <p class="std-p">所有必修课平均分 × 50%（不含公共选修课）</p>
            <div class="std-l2">专业技能加减分项（上限10分）</div>
            <table class="std-table">
              <thead><tr><th>项目</th><th>计分规则</th><th>上限</th></tr></thead>
              <tbody>
                <tr><td>不及格课程</td><td>每门 −2分</td><td>—</td></tr>
                <tr><td>未参加教学实践</td><td>每次 −2分</td><td>—</td></tr>
                <tr><td>英语四级（CET-4）</td><td>+4分，仅计一次</td><td>—</td></tr>
                <tr><td>英语六级（CET-6）</td><td>+6分，仅计一次</td><td>—</td></tr>
                <tr><td>普通话水平测试</td><td>一甲 +3.5 / 一乙 +3 / 二甲 +2.5 / 二乙 +2，仅计一次</td><td>—</td></tr>
                <tr><td>计算机等级证书</td><td>一级 +1 / 二级 +3 / 三级 +4 / 四级 +6，仅计一次</td><td>—</td></tr>
                <tr><td>职业资格证书</td><td>每本+3分</td><td>6分</td></tr>
                <tr><td>团体学科竞赛（前7名）</td><td>国家：一8/二7/三6/四5/参与4；省：一6/二5/三4/四3/参与2；市：一5/二4.5/三3.5/四2.5/参与1.5；校：一4/二3.5/三3/四2/参与1；院：一3/二2.5/三2/四1/参与0.5</td><td>8分</td></tr>
                <tr><td>个人学科竞赛</td><td>国家：一10/二9/三8/四7/参与4；省：一8/二7/三6/四5/参与3；市：一6/二5/三4/四3/参与2；校：一5/二4/三3/四2/参与1；院：一4/二3/三2/四1.5/参与1</td><td>10分</td></tr>
                <tr><td>创新创业项目（团队前7）</td><td>国家级 8分 / 省级 6分 / 校级 5分</td><td>8分</td></tr>
                <tr><td>社会实践（团队前7）</td><td>国家级 8分 / 省级 6分 / 市级或校级 5分 / 院级 3分</td><td>8分</td></tr>
                <tr><td>社会实践（个人）</td><td>国家级 10分 / 省级 8分 / 市级或校级 6分 / 院级 4分</td><td>10分</td></tr>
                <tr><td>论文发表（A类）</td><td>第1作者10/第2作者8/第3作者6/其他4分</td><td rowspan="5">10分</td></tr>
                <tr><td>论文发表（B类）</td><td>第1作者8/第2作者6/第3作者4/其他2分</td></tr>
                <tr><td>论文发表（C类）</td><td>第1作者6/第2作者5/第3作者4/其他2分</td></tr>
                <tr><td>论文发表（D类）</td><td>第1作者5/第2作者4/第3作者3/其他1分</td></tr>
                <tr><td>论文发表（E类）</td><td>第1作者4/第2作者3/第3作者2/其他0.5分</td></tr>
                <tr><td>教师科研项目</td><td>每项 +2分</td><td>6分</td></tr>
                <tr><td>创业孵化项目</td><td>每项 +2分</td><td>4分</td></tr>
                <tr><td>专利（发明专利）</td><td>+10分</td><td rowspan="2">10分</td></tr>
                <tr><td>专利（实用新型/软件著作权/外观设计）</td><td>每项 +2分</td></tr>
              </tbody>
            </table>
          </div>
        </Transition>
      </section>

      <section class="std-section">
        <div class="std-section-head" @click="stdOpen.moral = !stdOpen.moral">
          <div class="std-l1">思想道德素质（25分）</div>
          <span class="std-section-toggle" :class="{ open: stdOpen.moral }">▾</span>
        </div>
        <Transition name="std-body">
          <div class="std-section-body" v-show="stdOpen.moral">
            <div class="std-l2">基础分（8分）</div>
            <p class="std-p">满足6项基本行为规范得满分8分</p>
            <div class="std-l2">实践分（17分）各项上限</div>
            <table class="std-table">
              <thead><tr><th>项目</th><th>计分规则</th><th>上限</th></tr></thead>
              <tbody>
                <tr><td>政治活动（讲座/会议/党团日）</td><td>每次 +0.5分</td><td>10分</td></tr>
                <tr><td>马克思主义培训</td><td>每次 +0.5分</td><td>5分</td></tr>
                <tr><td>文明宿舍（校级）</td><td>+3分</td><td rowspan="3">6分</td></tr>
                <tr><td>文明宿舍（院级）</td><td>+2分</td></tr>
                <tr><td>文明宿舍（流动红旗）</td><td>每人每次 +1分</td></tr>
                <tr><td>班级职务</td><td>班长/团支书 +3 / 学委 +2 / 其他班委/宿舍长 +1 / 课代表/通信员 +0.5，同时担任多职取最高分</td><td>10分</td></tr>
                <tr><td>学生会职务</td><td>第一负责人 +5 / 第二三负责人 +4 / 部门负责人 +3 / 干事 +1，同时担任多职取最高分</td><td>10分</td></tr>
                <tr><td>社团干部</td><td>第一负责人 +3 / 第二负责人 +2 / 干事 +1，同时担任多职取最高分</td><td>—</td></tr>
                <tr><td>学校干部</td><td>部长及以上 +5 / 委员 +3，同时担任多职取最高分</td><td>—</td></tr>
                <tr><td>政治竞赛（团队前7）</td><td>同学科竞赛团体规则</td><td>8分</td></tr>
                <tr><td>政治竞赛（个人）</td><td>同学科竞赛个人规则</td><td>10分</td></tr>
                <tr><td>志愿服务</td><td>每次 +0.5分</td><td>5分</td></tr>
                <tr><td>荣誉称号</td><td>国家级 +6 / 省级 +5 / 市级 +4 / 校级 +3 / 院级 +1~2分</td><td>10分</td></tr>
              </tbody>
            </table>
          </div>
        </Transition>
      </section>

      <section class="std-section">
        <div class="std-section-head" @click="stdOpen.physical = !stdOpen.physical">
          <div class="std-l1">体美劳素质（15分）</div>
          <span class="std-section-toggle" :class="{ open: stdOpen.physical }">▾</span>
        </div>
        <Transition name="std-body">
          <div class="std-section-body" v-show="stdOpen.physical">
            <div class="std-l2">实践分（15分）各项上限</div>
            <table class="std-table">
              <thead><tr><th>项目</th><th>计分规则</th><th>上限</th></tr></thead>
              <tbody>
                <tr><td>青年志愿服务</td><td>每次 +1分</td><td>5分</td></tr>
                <tr><td>加入社团/协会</td><td>每个 +2分</td><td>4分</td></tr>
                <tr><td>体育竞赛（团队前7）</td><td>同学科竞赛团体规则</td><td>8分</td></tr>
                <tr><td>体育竞赛（个人）</td><td>同学科竞赛个人规则</td><td>10分</td></tr>
                <tr><td>文艺竞赛（团队前7）</td><td>同学科竞赛团体规则</td><td>8分</td></tr>
                <tr><td>文艺竞赛（个人）</td><td>同学科竞赛个人规则</td><td>10分</td></tr>
                <tr><td>参加学校/学院文化活动（观众）</td><td>每次 +0.3分</td><td>6分</td></tr>
                <tr><td>集体劳动（10人以上）</td><td>每次 +0.5分</td><td>5分</td></tr>
                <tr><td>科普宣传活动</td><td>每次 +1分</td><td>4分</td></tr>
              </tbody>
            </table>
          </div>
        </Transition>
      </section>

      <section class="std-section">
        <div class="std-section-head" @click="stdOpen.notes = !stdOpen.notes">
          <div class="std-l1">重要说明</div>
          <span class="std-section-toggle" :class="{ open: stdOpen.notes }">▾</span>
        </div>
        <Transition name="std-body">
          <div class="std-section-body" v-show="stdOpen.notes">
            <ul class="std-list">
              <li>团体竞赛仅排名前7名成员计分，其余成员不计分</li>
              <li>一次性证书（英语/普通话/计算机等级）仅在首次获得时计分，重复取得不重复计分</li>
              <li>班级职务、学生会职务、社团干部同时担任多个时，各组内仅取最高分职务计分</li>
              <li>专业技能分（10分）为加减分综合结果，不设下限（可为负数）</li>
              <li>论文发表按发表刊物级别（A/B/C/D/E类）和作者排名综合计分，同类上限10分</li>
              <li>专利发明专利与实用新型/软件著作权/外观设计专利合并上限10分</li>
              <li>填报时间：每学期开学后两周内，截止后不再受理新申报</li>
              <li>所有申报项目均需提供相应证明材料（证书、获奖证明等），审核通过后方可计分</li>
            </ul>
          </div>
        </Transition>
      </section>
    </div>
  </div>
</template>

<style scoped>
@keyframes pageFadeUp {
  from { opacity: 0; transform: translateY(14px); }
  to   { opacity: 1; transform: translateY(0); }
}
.standards-view {
  max-width: 900px;
  margin: 0 auto;
  padding: 56px 48px;
  animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both;
}
.std-head {
  margin-bottom: 8px;
  animation: pageFadeUp 0.42s cubic-bezier(0.22,1,0.36,1) 0.06s both;
}
.std-title {
  font-family: 'Noto Serif SC', serif;
  font-size: 28px;
  font-weight: 700;
  color: var(--text);
  margin-bottom: 6px;
}
.std-hint { font-size: 12px; color: var(--text-faint); letter-spacing: 0.5px; }
.std-divider { height: 1px; background: var(--border); margin-bottom: 40px; }
.std-body { display: flex; flex-direction: column; gap: 28px; }
.std-section {
  border: 1px solid var(--border);
  background: var(--bg);
  overflow: hidden;
}
.std-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 20px;
  cursor: pointer;
  user-select: none;
  background: var(--bg-sub);
  border-bottom: 1px solid var(--border);
  transition: background 0.15s;
}
.std-section-head:hover { background: var(--bg-hover); }
.std-l1 {
  font-family: 'Noto Serif SC', serif;
  font-size: 15px;
  font-weight: 700;
  color: var(--text);
  display: flex;
  align-items: center;
  gap: 10px;
}
.std-l1::before {
  content: '';
  display: inline-block;
  width: 3px;
  height: 16px;
  background: #C8392B;
  border-radius: 2px;
  flex-shrink: 0;
}
.std-section-toggle {
  font-size: 11px;
  color: var(--text-faint);
  letter-spacing: 1px;
  transition: transform 0.2s;
}
.std-section-toggle.open { transform: rotate(180deg); }
.std-section-body {
  padding: 20px;
  overflow: hidden;
}
.std-body-enter-active, .std-body-leave-active { transition: opacity 0.2s ease, transform 0.2s ease; transform-origin: top; }
.std-body-enter-from, .std-body-leave-to { opacity: 0; transform: scaleY(0.96); }
.std-body-enter-to, .std-body-leave-from { opacity: 1; transform: scaleY(1); }
.std-l2 { font-size: 12px; font-weight: 600; color: var(--text-sub); margin: 16px 0 8px; letter-spacing: 0.5px; text-transform: uppercase; }
.std-l2:first-child { margin-top: 0; }
.std-p { font-size: 13px; color: var(--text-sub); line-height: 1.8; margin-bottom: 10px; }
.std-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.std-table th { background: var(--bg-sub); color: var(--text-muted); font-weight: 500; text-align: left; padding: 8px 12px; border-bottom: 1px solid var(--border); letter-spacing: 1px; font-size: 10px; text-transform: uppercase; }
.std-table td { padding: 9px 12px; border-bottom: 1px solid var(--border-light); color: var(--text-sub); line-height: 1.6; vertical-align: top; }
.std-table tr:last-child td { border-bottom: none; }
.std-table tr:hover td { background: var(--bg-hover); }
.std-list { padding-left: 0; display: flex; flex-direction: column; gap: 8px; list-style: none; }
.std-list li {
  font-size: 13px;
  color: var(--text-sub);
  line-height: 1.8;
  padding-left: 16px;
  position: relative;
}
.std-list li::before {
  content: '—';
  position: absolute;
  left: 0;
  color: var(--text-faint);
  font-size: 11px;
}
</style>
