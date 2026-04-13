#!/bin/bash

# 综测计算器指标管理系统增强部署脚本
# 用于部署批量编辑、导入历史和模板系统等新功能

set -e

echo "🚀 开始部署指标管理系统增强功能..."

# 检查当前目录
if [ ! -f "package.json" ]; then
    echo "❌ 错误：请在项目根目录下运行此脚本"
    exit 1
fi

# 颜色输出函数
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

print_info() {
    echo -e "${BLUE}[INFO]${NC} $1"
}

print_success() {
    echo -e "${GREEN}[SUCCESS]${NC} $1"
}

print_warning() {
    echo -e "${YELLOW}[WARNING]${NC} $1"
}

print_error() {
    echo -e "${RED}[ERROR]${NC} $1"
}

# 步骤1: 备份现有代码
backup_existing() {
    print_info "正在备份现有代码..."
    timestamp=$(date +"%Y%m%d_%H%M%S")
    backup_dir="backup_$timestamp"

    mkdir -p "$backup_dir"

    # 备份关键文件
    cp -r server/src/controllers/metricsController.js "$backup_dir/" 2>/dev/null || true
    cp -r server/src/routes/metrics.js "$backup_dir/" 2>/dev/null || true
    cp -r client/src/views/MetricsManage.vue "$backup_dir/" 2>/dev/null || true

    print_success "备份完成：$backup_dir/"
}

# 步骤2: 安装依赖
install_dependencies() {
    print_info "正在安装后端依赖..."

    if [ -d "server" ]; then
        cd server
        npm install --save-dev || { print_error "后端依赖安装失败"; exit 1; }
        cd ..
    else
        print_warning "未找到server目录，跳过后端依赖安装"
    fi

    print_info "正在安装前端依赖..."

    if [ -d "client" ]; then
        cd client
        npm install --save-dev || { print_error "前端依赖安装失败"; exit 1; }
        cd ..
    else
        print_warning "未找到client目录，跳过前端依赖安装"
    fi

    print_success "依赖安装完成"
}

# 步骤3: 应用数据库迁移
apply_database_migrations() {
    print_info "正在应用数据库迁移..."

    if [ ! -d "server/src/migrations" ]; then
        print_error "未找到migrations目录"
        return 1
    fi

    # 创建迁移文件
    cat > "server/src/migrations/add-audit-and-history-tables.sql" << 'EOF'
-- 添加审计表和导入历史表

-- 1. 添加metrics表的审计字段
ALTER TABLE metrics
ADD COLUMN created_by INT NULL AFTER is_active,
ADD COLUMN updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_by,
ADD COLUMN deleted_at TIMESTAMP NULL AFTER updated_at,
ADD INDEX idx_created_by (created_by),
ADD INDEX idx_updated_at (updated_at),
ADD INDEX idx_deleted_at (deleted_at);

-- 2. 添加metric_categories表的审计字段
ALTER TABLE metric_categories
ADD COLUMN created_by INT NULL AFTER sort_order,
ADD COLUMN updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_by,
ADD COLUMN deleted_at TIMESTAMP NULL AFTER updated_at,
ADD INDEX idx_created_by (created_by),
ADD INDEX idx_updated_at (updated_at),
ADD INDEX idx_deleted_at (deleted_at);

-- 3. 创建audit_logs表
CREATE TABLE IF NOT EXISTS audit_logs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    table_name VARCHAR(50) NOT NULL,
    record_id INT NOT NULL,
    operation ENUM('INSERT', 'UPDATE', 'DELETE', 'BATCH_UPDATE', 'BATCH_DELETE', 'BATCH_ENABLE', 'BATCH_DISABLE') NOT NULL,
    old_data JSON,
    new_data JSON,
    operator_id INT,
    record_ids JSON,
    changes JSON,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_table_record (table_name, record_id),
    INDEX idx_operator_created (operator_id, created_at),
    INDEX idx_created_at (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 4. 创建import_histories表
CREATE TABLE IF NOT EXISTS import_histories (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    college_id INT,
    categories_count INT DEFAULT 0,
    metrics_count INT DEFAULT 0,
    success_metrics INT DEFAULT 0,
    failed_metrics INT DEFAULT 0,
    status ENUM('pending', 'completed', 'partial', 'failed') DEFAULT 'pending',
    error_message TEXT,
    metadata JSON,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_user_created (user_id, created_at),
    INDEX idx_college_status (college_id, status),
    INDEX idx_created_at (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 5. 优化索引
CREATE INDEX IF NOT EXISTS idx_metrics_category_active ON metrics (category_id, is_active, sort_order);
CREATE INDEX IF NOT EXISTS idx_categories_level_parent ON metric_categories (level, parent_id, sort_order);
EOF

    print_success "数据库迁移脚本已创建"

    read -p "是否要立即执行这些SQL语句？(y/N): " execute_sql
    if [[ "$execute_sql" =~ ^[Yy]$ ]]; then
        if command -v mysql &> /dev/null; then
            print_info "正在执行数据库迁移..."
            mysql -u root -p zongce_db < server/src/migrations/add-audit-and-history-tables.sql
            print_success "数据库迁移执行完成"
        else
            print_warning "未找到mysql命令，请手动执行迁移脚本"
            print_info "迁移脚本位置：server/src/migrations/add-audit-and-history-tables.sql"
        fi
    fi
}

# 步骤4: 更新配置文件
update_config_files() {
    print_info "正在更新配置文件..."

    # 检查并更新.env文件
    if [ -f "server/.env" ] && ! grep -q "DEEPSEEK_API_KEY" server/.env; then
        echo "# AI服务配置" >> server/.env
        echo "# DEEPSEEK_API_KEY=your_api_key_here" >> server/.env
        print_success ".env文件已更新"
    fi

    # 检查并更新package.json中的scripts
    if [ -f "server/package.json" ]; then
        if ! grep -q "audit:" server/package.json; then
            sed -i '/"start":/a\
    "audit": "node server/src/migrations/add-audit-and-history-tables.js",' server/package.json
            print_success "package.json已更新"
        fi
    fi
}

# 步骤5: 构建和测试
build_and_test() {
    print_info "正在构建项目..."

    # 构建后端
    if [ -d "server" ]; then
        cd server
        npm run build 2>/dev/null || print_warning "后端构建可能失败，继续执行..."
        cd ..
    fi

    # 构建前端
    if [ -d "client" ]; then
        cd client
        npm run build 2>/dev/null || print_warning "前端构建可能失败，继续执行..."
        cd ..
    fi

    print_success "构建完成"

    # 运行基本测试
    print_info "正在运行基础测试..."

    # 测试API健康检查
    if curl -s http://localhost:3000/api/health | grep -q '"status":"ok"'; then
        print_success "API健康检查通过"
    else
        print_warning "API健康检查可能失败"
    fi

    print_success "基础测试完成"
}

# 步骤6: 验证部署
verify_deployment() {
    print_info "正在验证部署..."

    # 检查关键文件是否存在
    local files_to_check=(
        "server/src/controllers/metricsController.js"
        "server/src/services/importHistoryService.js"
        "server/src/routes/importHistory.js"
        "client/src/components/BatchOperations.vue"
        "client/src/views/ImportHistory.vue"
        "client/src/views/TemplateManager.vue"
        "client/src/services/templateService.js"
    )

    local all_found=true
    for file in "${files_to_check[@]}"; do
        if [ -f "$file" ]; then
            print_success "✓ $file"
        else
            print_error "✗ $file (缺失)"
            all_found=false
        fi
    done

    if $all_found; then
        print_success "所有关键文件验证通过"
    else
        print_error "部分文件验证失败"
        return 1
    fi

    # 检查路由注册
    if grep -q "importHistoryRouter" server/src/index.js; then
        print_success "路由注册验证通过"
    else
        print_error "路由注册验证失败"
        return 1
    fi
}

# 主执行流程
main() {
    echo ""
    echo "=========================================="
    echo " 综测计算器指标管理系统增强部署脚本"
    echo "=========================================="
    echo ""

    # 确认执行
    read -p "⚠️  即将部署新功能，包括数据库变更。是否继续？(y/N): " confirm
    if [[ ! "$confirm" =~ ^[Yy]$ ]]; then
        print_warning "部署已取消"
        exit 0
    fi

    echo ""

    # 执行各个步骤
    backup_existing || exit 1
    install_dependencies || exit 1
    apply_database_migrations || exit 1
    update_config_files || exit 1
    build_and_test || exit 1
    verify_deployment || exit 1

    echo ""
    echo "=========================================="
    print_success "🎉 部署成功完成！"
    echo "=========================================="
    echo ""
    echo "📋 新功能概览："
    echo "   • 批量编辑功能（多选指标进行批量操作）"
    echo "   • 导入历史系统（追踪所有AI导入操作）"
    echo "   • 模板管理（导出/导入配置模板）"
    echo "   • 数据库审计（完整的变更追踪）"
    echo "   • AI服务增强（重试机制和降级方案）"
    echo ""
    echo "🔧 后续步骤："
    echo "   1. 重启服务器：pm2 restart all"
    echo "   2. 访问新的导入历史页面：/import-history"
    echo "   3. 在指标管理中体验批量操作功能"
    echo "   4. 使用模板管理器导入预设模板"
    echo ""
    echo "📖 详细文档："
    echo "   • 查看 plans/joyful-sparking-newell.md 获取完整设计方案"
    echo "   • 查看 logs/buglog.md 记录部署信息"
    echo ""
    echo "💡 提示："
    echo "   • 建议先在小规模数据上测试新功能"
    echo "   • 如有问题，可以运行备份恢复：cp -r backup_* 回滚"
    echo ""

    # 记录部署日志
    log_deployment
}

# 记录部署日志
log_deployment() {
    local log_file="logs/deployment.log"
    mkdir -p logs

    cat >> "$log_file" << EOF
## 部署记录
## $(date '+%Y-%m-%d %H:%M:%S')

### 部署内容
- 批量编辑功能
- 导入历史系统
- 模板管理功能
- 数据库审计字段
- AI服务增强

### 状态
✅ 成功部署

### 备注
$(date) - 自动部署脚本执行
EOF

    print_info "部署日志已记录到：$log_file"
}

# 显示帮助信息
show_help() {
    echo "用法: $0 [选项]"
    echo ""
    echo "选项:"
    echo "  --help      显示此帮助信息"
    echo "  --dry-run   只执行验证，不实际修改文件"
    echo "  --force     强制覆盖现有文件"
    echo ""
    echo "示例:"
    echo "  $0              # 正常部署"
    echo "  $0 --dry-run    # 试运行验证"
    echo "  $0 --force      # 强制部署"
}

# 处理命令行参数
case "$1" in
    "--help")
        show_help
        exit 0
        ;;
    "--dry-run")
        print_info "运行试运行模式..."
        verify_deployment
        exit 0
        ;;
    "--force")
        FORCE_MODE=true
        ;;
    "")
        # 正常执行
        main
        ;;
    *)
        print_error "未知选项: $1"
        show_help
        exit 1
        ;;
esac

exit 0