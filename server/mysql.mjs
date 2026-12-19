import { REVIEW_TABLES, reviewColumnType } from './director-review/schema.mjs';
import {V2_TABLES,v2ColumnType,v2Constraints} from './storyboard-video-v2/schema.mjs';
import {HISTORY_TABLES,historyColumnType,historyConstraints} from './storyboard/history-schema.mjs';
import { ATTRIBUTE_TABLES, attributeColumnType } from './project-attributes/schema.mjs';
import { SERIES_TABLES, seriesMysqlColumnType, seriesConstraints } from './project-series/schema.mjs';
import {VIDEO_TABLES,videoColumnType} from './storyboard-video/schema.mjs';
import {SCRIPT_TABLES,scriptColumnType,scriptConstraints} from './project-scripts/schema.mjs';
import {TABLES as GENERATION_TABLES,generationColumnType,generationConstraints} from './storyboard-generation/schema.mjs';
import { PROMPT_TABLES, promptMysqlColumnType, promptConstraints } from "./prompt-templates/schema.mjs";
import { CREATIVE_TABLES, creativeColumnType, creativeConstraints } from "./project-assets/schema.mjs";
import { STORYBOARD_TABLES, storyboardColumnType, storyboardConstraints } from "./storyboard/db-schema.mjs";
import { CODEX_TABLES, codexColumnType, codexConstraints } from "./prompt-codex/schema.mjs";
import {CONCIERGE_TABLES,conciergeColumnType} from './concierge/schema.mjs';
import {MUSIC_TABLES,musicColumnType,musicConstraints,musicMysqlIndexes} from './project-music/schema.mjs';
import {NOTICE_TABLES,noticeColumnType,noticeConstraints,noticeMysqlIndexes} from './notices/schema.mjs';
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import mysql from "mysql2/promise";
import { MysqlDatabase } from "./mysql-db.mjs";
import { UPLOAD_TABLES, uploadMysqlColumnType, uploadConstraints, uploadOrderBy } from "./cloud-upload-batch-store.mjs";
const TABLES = ["roots", "assets", "operations"];
// Some existing metadata tables have a named/composite primary key, not `id`.
const migrationKeys = table => ['concierge_scopes','concierge_rules'].includes(table)?['scope']:table === "asset_repair_journal" ? ["operation_id"] : table === "asset_metadata_clock" ? ["singleton_id"] : table === "asset_metadata_fields" ? ["asset_id", "field"] : ["id"];
const migrationOrder = table => Object.hasOwn(UPLOAD_TABLES, table) ? uploadOrderBy(table) : migrationKeys(table).map(k => "`" + k + "`").join(",");
export function validateConfig(input, previous = {}) {
  const port = Number(input.port ?? 3306);
  if (!["127.0.0.1", "localhost", "::1"].includes(input.host))
    throw Error("只允许连接本机 MySQL");
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw Error("MySQL 端口无效");
  if (!/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(input.database || ""))
    throw Error("数据库名称须以字母开头，只包含字母、数字和下划线");
  if (
    typeof input.user !== "string" ||
    !input.user.trim() ||
    input.user.length > 64
  )
    throw Error("请输入有效的 MySQL 用户名");
  if (input.password !== undefined && typeof input.password !== "string")
    throw Error("密码参数无效");
  const sameUser =
    input.user.trim() === previous.user &&
    input.host === previous.host &&
    port === previous.port;
  return {
    host: input.host,
    port,
    database: input.database,
    user: input.user.trim(),
    password: input.password ?? (sameUser ? previous.password : "") ?? "",
  };
}
export function safeError(e, migrationStep) {
  const message = (
    {
      ER_ACCESS_DENIED_ERROR: "MySQL 账户或密码错误",
      ER_DBACCESS_DENIED_ERROR: "MySQL 数据库访问权限不足",
      ER_TABLEACCESS_DENIED_ERROR: "MySQL 建表或写入权限不足",
      ECONNREFUSED: "无法连接本机 MySQL，请检查服务和端口",
      ETIMEDOUT: "连接本机 MySQL 超时",
      ER_PRIMARY_CANT_HAVE_NULL: "MySQL 主键不能允许空值，请检查迁移表结构",
      ER_BAD_NULL_ERROR: "MySQL 字段不允许空值，请检查待迁移数据",
      ER_DUP_ENTRY: "MySQL 唯一约束冲突，请检查待迁移数据",
    }[e.code] ||
    (e.localMessage ? e.message : "MySQL 操作失败，请检查连接和数据库权限")
  );
  const phases = {schema: "建表", copy: "复制", verify: "校验"};
  const phase = Object.hasOwn(phases, migrationStep?.phase) ? phases[migrationStep.phase] : null;
  // Only our migration phase and a source table identifier, never SQL/driver details.
  return phase && /^[a-z][a-z0-9_]{0,63}$/.test(migrationStep?.table ?? "")
    ? `${message}（迁移${phase}：${migrationStep.table}）` : message;
}
function error(message) {
  const e = Error(message);
  e.localMessage = true;
  return e;
}
function checksum(rows, columns) {
  return crypto
    .createHash("sha256")
    .update(
      JSON.stringify(rows.map((row) => columns.map((c) => row[c] ?? null))),
    )
    .digest("hex");
}
/**
 * SQLite 列 → MySQL 列类型。
 *
 * 关键约束：**会被建索引的列不能落到 LONGTEXT**。以前凡是非 INT/REAL 一律 LONGTEXT，
 * 于是"从 SQLite 迁移过来的库"里 assets.sha256 成了 LONGTEXT，再对它建索引会被 MySQL 以
 * ER_BLOB_KEY_WITHOUT_LENGTH (1170) 拒绝，启动直接失败（已在隔离实例上实测复现）。
 * 所以哈希类列统一 VARCHAR(64)，与 library.mjs 里 ALTER TABLE 的显式类型保持一致。
 * 独立导出是为了能脱离数据库单测这条映射。
 */
export function mysqlColumnType(table, col) {
  if (Object.hasOwn(SERIES_TABLES, table)) return seriesMysqlColumnType(table, col.name);
  if(Object.hasOwn(CONCIERGE_TABLES,table))return conciergeColumnType(table,col);
  if(Object.hasOwn(MUSIC_TABLES,table))return musicColumnType(table,col);
  if(Object.hasOwn(NOTICE_TABLES,table))return noticeColumnType(table,col);
  if(Object.hasOwn(V2_TABLES,table))return v2ColumnType(table,col);
  if(Object.hasOwn(VIDEO_TABLES,table))return videoColumnType(table,col);
  if(REVIEW_TABLES.includes(table))return reviewColumnType(col.name);
  if(Object.hasOwn(SCRIPT_TABLES,table))return scriptColumnType(table,col);
  if (Object.hasOwn(ATTRIBUTE_TABLES, table)) return attributeColumnType(table, col);
  if(Object.hasOwn(GENERATION_TABLES,table))return generationColumnType(table,col);
  if (Object.hasOwn(HISTORY_TABLES,table)) return historyColumnType(table,col);
  if (Object.hasOwn(STORYBOARD_TABLES,table)) return storyboardColumnType(table,col);
  if (Object.hasOwn(CREATIVE_TABLES,table)) return creativeColumnType(table,col) + (table === 'creative_schema' && col.name === 'id' ? ' PRIMARY KEY' : '');
  if (Object.hasOwn(CODEX_TABLES,table)) return codexColumnType(table,col);
  if (Object.hasOwn(PROMPT_TABLES,table)) return promptMysqlColumnType(table,col);
  if (["asset_metadata_clock", "asset_metadata_fields"].includes(table)) {
    if (col.name === "singleton_id") return "BIGINT PRIMARY KEY";
    if (["asset_id", "domain_id"].includes(col.name)) return "VARCHAR(36)";
    if (["schema_sha256", "db_identity", "value_sha256"].includes(col.name)) return "CHAR(64)";
    if (col.name === "field") return "VARCHAR(24)";
    if (["coverage", "provenance"].includes(col.name)) return "VARCHAR(32)";
    if (["seq", "version", "modified_ms"].includes(col.name)) return "BIGINT";
    throw error("未知字段证据列，未迁移");
  }
  if (table === "asset_repair_journal") {
    if (["operation_id","canonical_asset_id","alias_asset_id","from_root_id","to_root_id"].includes(col.name)) return "VARCHAR(36)" + (col.name === "operation_id" ? " PRIMARY KEY" : "");
    if (["idempotency_key","input_sha256"].includes(col.name)) return "CHAR(64)";
    if (col.name === "phase") return "VARCHAR(24)";
    if (["version","created_ms","updated_ms"].includes(col.name)) return "BIGINT";
    return "LONGTEXT";
  }
  if(Object.hasOwn(UPLOAD_TABLES,table))return uploadMysqlColumnType(table,col);
  if (col.name === "id") return "VARCHAR(36) PRIMARY KEY";
  if (/(sha256|sha1|md5|_hash|hash)$/i.test(String(col.name))) return "VARCHAR(64)";
  if (table === "asset_subcategories" && col.name === "name") return "VARCHAR(120)";
  if (table === "media_projects" && col.name === "name") return "VARCHAR(120)";
  if (table === 'media_projects' && col.name === 'project_kind') return "VARCHAR(16)";
  if (table === 'media_projects' && col.name === 'system_key') return "VARCHAR(40)";
  if (table === "project_assets" && ["project_id", "asset_id"].includes(col.name)) return "VARCHAR(36)";
  if (table === "project_renders" && col.name === "revision") return "BIGINT";
  if (["project_timelines", "project_timeline_batches", "project_manual_assets", "project_renders"].includes(table) && ["project_id", "timeline_id", "asset_id", "revision", "head_id"].includes(col.name)) return "VARCHAR(36)";
  if (table === "music_category_links" || (table === "asset_subcategories" && col.name === "category_id")) return "VARCHAR(36)";
  if (/INT/.test(col.type)) return "BIGINT";
  if (/REAL/.test(col.type)) return "DOUBLE";
  return "LONGTEXT";
}

export class MysqlStorage {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.configPath = path.join(dataDir, "mysql-connection.json");
    this.config = null;
    this.database = null;
    this.lib = null;
    this.migrating = false;
    this.restartRequired = false;
    this.state = {
      status: "disabled",
      lastSync: null,
      counts: null,
      error: "",
    };
  }
  async init() {
    await fs.mkdir(this.dataDir, { recursive: true });
    const idFile = path.join(this.dataDir, "mysql-source-id");
    try {
      this.sourceId = (await fs.readFile(idFile, "utf8")).trim();
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
      this.sourceId = crypto.randomUUID();
      await fs.writeFile(idFile, this.sourceId, { mode: 0o600, flag: "wx" });
    }
    let saved;
    try {
      saved = JSON.parse(await fs.readFile(this.configPath, "utf8"));
    } catch (e) {
      if (e.code !== "ENOENT")
        throw error("数据库连接配置损坏，未切换到 SQLite");
      return this;
    }
    this.config = validateConfig(saved, saved);
    try {
      this.database = new MysqlDatabase(this.config);
      const marker = this.database
        .prepare("SELECT source_id FROM shiguang_database_meta WHERE id=1")
        .get();
      if (marker?.source_id !== this.sourceId)
        throw error("MySQL 数据库归属不匹配，未使用该库");
      this.state = {
        status: "ready",
        lastSync: saved.migratedAt,
        counts: saved.counts,
        error: "",
      };
    } catch (e) {
      this.database?.close();
      throw error(safeError(e) + "；未切回 SQLite");
    }
    return this;
  }
  attach(lib) {
    this.lib = lib;
  }
  publicState() {
    const c = this.config || {
      host: "127.0.0.1",
      port: 3306,
      database: "shiguang_media",
      user: "",
    };
    return {
      config: {
        host: c.host,
        port: c.port,
        database: c.database,
        user: c.user,
        hasPassword: !!c.password,
      },
      ...this.state,
      mode: this.database ? "mysql" : "sqlite",
      configuredMode: this.config ? "mysql" : "sqlite",
      restartRequired: this.restartRequired,
      readOnly: this.restartRequired,
      message: this.restartRequired ? "数据已迁移，请正常关闭并重新启动拾光后使用 MySQL；重启前仅可读取" : "",
      migrating: this.migrating,
    };
  }
  async connect(c, withDatabase = false) {
    return mysql.createConnection({
      host: c.host,
      port: c.port,
      user: c.user,
      password: c.password,
      ...(withDatabase ? { database: c.database } : {}),
      charset: "utf8mb4",
      connectTimeout: 5000,
      multipleStatements: false,
    });
  }
  async test(input) {
    let conn;
    try {
      conn = await this.connect(validateConfig(input, this.config || {}));
      await conn.execute("SELECT 1");
      return { connected: true };
    } catch (e) {
      throw error(safeError(e));
    } finally {
      await conn?.end();
    }
  }
  async activate(input) {
    if (this.restartRequired) throw error("数据已迁移，请重启拾光后使用 MySQL，未重复迁移");
    if (this.migrating) throw error("数据库迁移进行中");
    const c = validateConfig(input, this.config || {});
    if (this.database)
      throw error(
        "已使用 MySQL 主数据库；更换数据库需单独迁移，未覆盖现有配置",
      );
    if (
      this.lib.locks.size || this.lib.workers || this.lib.metadataPending?.size || this.lib.metadataQueue?.length ||
      [...this.lib.jobs.values()].some((j) => !["done", "failed", "partial", "cancelled", "interrupted"].includes(j.status))
    )
      throw error("请等待扫描或文件操作完成后再迁移");
    if (this.lib.db.prepare("SELECT operation_id FROM asset_repair_journal WHERE alias_asset_id IS NOT NULL LIMIT 1").get()) throw error("存在已合并记录，尚未验证其 MySQL 迁移，未切换数据库");
    this.migrating = true;
    this.lib.migrating = true;
    this.state.status = "syncing";
    this.state.error = "";
    const sourceDb = this.lib.db;
    let conn, migrationStep, previousQueryOnly;
    try {
      // Freeze every writer on the actual source connection, including prepared
      // statements held by old owners and background callbacks, before any await.
      previousQueryOnly = sourceDb.pragma("query_only", {simple: true});
      sourceDb.pragma("query_only = ON");
      conn = await this.connect(c);
      const backups = path.join(this.dataDir, "backups");
      await fs.mkdir(backups, { recursive: true });
      const backup = path.join(backups, `before-mysql-${Date.now()}.sqlite`);
      await this.lib.db.backup(backup);
      const tables = [...TABLES];
      if (
        this.lib.db
          .prepare(
            "SELECT name FROM sqlite_master WHERE type='table' AND name='openai_diagnostics'",
          )
          .get()
      )
        tables.push("openai_diagnostics");
      if (
        this.lib.db
          .prepare(
            "SELECT name FROM sqlite_master WHERE type='table' AND name='app_secrets'",
          )
          .get()
      )
        tables.push("app_secrets");
      if (
        this.lib.db
          .prepare(
            "SELECT name FROM sqlite_master WHERE type='table' AND name='music_analyses'",
          )
          .get()
      )
        tables.push("music_analyses");
      if (
        this.lib.db
          .prepare(
            "SELECT name FROM sqlite_master WHERE type='table' AND name='asset_tags'",
          )
          .get()
      )
        tables.push("asset_tags");
      if (
        this.lib.db
          .prepare(
            "SELECT name FROM sqlite_master WHERE type='table' AND name='music_categories'",
          )
          .get()
      )
        tables.push("music_categories");
      if (
        this.lib.db
          .prepare(
            "SELECT name FROM sqlite_master WHERE type='table' AND name='music_category_links'",
          )
          .get()
      )
        tables.push("music_category_links");
      for (const table of ["asset_subcategories", "category_hierarchy_meta", "duplicate_audio_reports", "media_projects", "project_assets", "metadata_batches", "project_timelines", "project_timeline_batches", "project_manual_assets", "project_renders", "asset_repair_journal", "asset_metadata_clock", "asset_metadata_fields"])
        if (this.lib.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table)) tables.push(table);
      for(const table of Object.keys(PROMPT_TABLES))if(this.lib.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table))tables.push(table);
      for(const table of Object.keys(V2_TABLES))if(this.lib.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table))tables.push(table);
      for(const table of Object.keys(VIDEO_TABLES))if(this.lib.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table))tables.push(table);
      for(const table of [...Object.keys(SCRIPT_TABLES),...REVIEW_TABLES])if(this.lib.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table))tables.push(table);
      for (const table of Object.keys(ATTRIBUTE_TABLES)) {
        if (this.lib.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table)) tables.push(table);
      }
      for (const table of Object.keys(SERIES_TABLES)) {
        if (this.lib.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table)) tables.push(table);
      }
      for(const table of Object.keys(CREATIVE_TABLES))if(this.lib.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table))tables.push(table);
      for(const table of Object.keys(HISTORY_TABLES))if(this.lib.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table))tables.push(table);
      for(const table of Object.keys(STORYBOARD_TABLES))if(this.lib.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table))tables.push(table);
      for(const table of Object.keys(GENERATION_TABLES))if(this.lib.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table))tables.push(table);
      for(const table of Object.keys(CODEX_TABLES))if(this.lib.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table))tables.push(table);
      for(const table of Object.keys(CONCIERGE_TABLES))if(this.lib.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table))tables.push(table);
      for(const table of Object.keys(MUSIC_TABLES))if(this.lib.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table))tables.push(table);
      for(const table of Object.keys(NOTICE_TABLES))if(this.lib.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table))tables.push(table);
      for(const table of Object.keys(UPLOAD_TABLES))if(this.lib.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table))tables.push(table);
      const snapshot = this.lib.db.transaction(() =>
        Object.fromEntries(
          tables.map((t) => [
            t,
            {
              columns: this.lib.db.prepare(`PRAGMA table_info(${t})`).all(),
              rows: this.lib.db
                .prepare(
                  `SELECT * FROM ${t} ORDER BY ${t === "operations" ? "rowid" : migrationOrder(t)}`,
                )
                .all(),
            },
          ]),
        ),
      )();
      await conn.query(
        `CREATE DATABASE IF NOT EXISTS \`${c.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_bin`,
      );
      await conn.changeUser({ database: c.database });
      const [existing] = await conn.execute(
        "SELECT TABLE_NAME name FROM information_schema.TABLES WHERE TABLE_SCHEMA=?",
        [c.database],
      );
      const names = new Set(existing.map((r) => r.name));
      if (
        !names.has("shiguang_database_meta") &&
        tables.some((t) => names.has(t))
      )
        throw error("目标数据库存在同名表，请选择新的独立数据库");
      await conn.query(
        "CREATE TABLE IF NOT EXISTS shiguang_database_meta (id INT PRIMARY KEY,source_id VARCHAR(36) NOT NULL,schema_version INT NOT NULL) ENGINE=InnoDB",
      );
      await conn.execute(
        "INSERT IGNORE INTO shiguang_database_meta VALUES(1,?,1)",
        [this.sourceId],
      );
      const [marker] = await conn.execute(
        "SELECT * FROM shiguang_database_meta WHERE id=1",
      );
      if (
        marker[0]?.source_id !== this.sourceId ||
        marker[0]?.schema_version !== 1
      )
        throw error("目标数据库属于其他素材库，未覆盖任何数据");
      for (const t of tables) {
        migrationStep = {phase: "schema", table: t};
        const defs = snapshot[t].columns.map((col) => {
          const type = mysqlColumnType(t, col);
          // SQLite TEXT PRIMARY KEY can report notnull=0; MySQL primary keys
          // (including table-level/composite keys) must always be NOT NULL.
          if (col.pk || /\bPRIMARY KEY\b/.test(type)) col = {...col, notnull: 1};
          if(Object.hasOwn(GENERATION_TABLES,t))return `\`${col.name}\` ${type}${col.notnull?" NOT NULL":" NULL"}`;
          if(Object.hasOwn(CODEX_TABLES,t)||Object.hasOwn(CONCIERGE_TABLES,t)||Object.hasOwn(MUSIC_TABLES,t)||Object.hasOwn(NOTICE_TABLES,t))return `\`${col.name}\` ${type}${col.notnull?" NOT NULL":" NULL"}`;
          if(Object.hasOwn(PROMPT_TABLES,t))return `\`${col.name}\` ${type}${col.notnull?" NOT NULL":" NULL"}`;
          if(Object.hasOwn(V2_TABLES,t))return `\`${col.name}\` ${type}${col.notnull?" NOT NULL":" NULL"}`;
          if(Object.hasOwn(VIDEO_TABLES,t))return `\`${col.name}\` ${type}${col.notnull?" NOT NULL":" NULL"}`;
          if (Object.hasOwn(ATTRIBUTE_TABLES, t)) return `\`${col.name}\` ${type}${ATTRIBUTE_TABLES[t][col.name] === "optional_project" ? "" : " NOT NULL"}`;
          if (Object.hasOwn(SERIES_TABLES, t)) return `\`${col.name}\` ${type}${col.notnull ? " NOT NULL" : " NULL"}`;
          if(Object.hasOwn(SCRIPT_TABLES,t))return `\`${col.name}\` ${type}${col.notnull?" NOT NULL":" NULL"}`;
          if(Object.hasOwn(CREATIVE_TABLES,t))return `\`${col.name}\` ${type}${col.notnull?" NOT NULL":" NULL"}${t==='creative_assets'&&col.name==='archived_at'?" DEFAULT 0":""}`;
          if(Object.hasOwn(STORYBOARD_TABLES,t)||Object.hasOwn(HISTORY_TABLES,t))return `\`${col.name}\` ${type}${col.notnull?" NOT NULL":" NULL"}`;
          if(Object.hasOwn(UPLOAD_TABLES,t))return `\`${col.name}\` ${type}${col.notnull?" NOT NULL":" NULL"}${col.dflt_value!==null?" DEFAULT "+col.dflt_value:""}`;
          return `\`${col.name}\` ${type}${col.pk || /PRIMARY KEY/.test(type) ? " NOT NULL" : col.dflt_value !== null ? " DEFAULT " + (type === "LONGTEXT" ? "(" + col.dflt_value + ")" : col.dflt_value) : " NULL"}`;
        });
        if(Object.hasOwn(UPLOAD_TABLES,t))defs.push(...uploadConstraints(t));
        if(Object.hasOwn(SCRIPT_TABLES,t))defs.push(...scriptConstraints(t));
        if(Object.hasOwn(PROMPT_TABLES,t))defs.push(...promptConstraints(t));
        if(Object.hasOwn(CREATIVE_TABLES,t))defs.push(...creativeConstraints(t));
        if(Object.hasOwn(V2_TABLES,t))defs.push(...v2Constraints(t));
        if(Object.hasOwn(HISTORY_TABLES,t))defs.push(...historyConstraints(t));
        if(Object.hasOwn(STORYBOARD_TABLES,t))defs.push(...storyboardConstraints(t));
        if(t === 'media_projects' && snapshot[t].columns.some(c=>c.name==='system_key')) defs.push('UNIQUE(system_key)', 'UNIQUE(name)');
        if(Object.hasOwn(GENERATION_TABLES,t))defs.push(...generationConstraints(t));
        if(Object.hasOwn(CODEX_TABLES,t))defs.push(...codexConstraints(t));
        if(Object.hasOwn(MUSIC_TABLES,t))defs.push(...musicConstraints(t),...musicMysqlIndexes(t));
        if(Object.hasOwn(NOTICE_TABLES,t))defs.push(...noticeConstraints(t),...noticeMysqlIndexes(t));
        if (Object.hasOwn(SERIES_TABLES, t)) defs.push("PRIMARY KEY(id)", ...seriesConstraints(t));
        if (t === "asset_metadata_fields") defs.push("PRIMARY KEY(asset_id,field)");
        // Evidence is retained by migration, but MySQL latest remains unsupported.
        if (t === "operations")
          defs.push("operation_seq BIGINT AUTO_INCREMENT UNIQUE");
        if (t === "asset_subcategories") defs.push("UNIQUE(category_id,name)");
        if (t === "media_projects") defs.push("UNIQUE(name)");
        if (t === "project_manual_assets") defs.push("UNIQUE(project_id,asset_id)");
        if (t === "project_assets") defs.push("UNIQUE(project_id,asset_id)", "INDEX project_assets_asset(asset_id)");
        if (t === "asset_repair_journal") defs.push("UNIQUE(idempotency_key)", "UNIQUE(alias_asset_id)");
        if (t === "music_category_links")
          defs.push(
            "UNIQUE(asset_id,category_id)",
            "INDEX music_link_category(category_id)",
          );
        if (t === "music_analyses")
          defs.push(
            "cache_hash CHAR(64) GENERATED ALWAYS AS (SHA2(cache_key,256)) STORED UNIQUE",
          );
        if (t === "music_categories" || t === "asset_tags")
          defs.push(
            "name_hash CHAR(64) GENERATED ALWAYS AS (SHA2(name,256)) STORED UNIQUE",
          );
        if (t === "assets" || t === "roots")
          defs.push(
            "path_hash CHAR(64) GENERATED ALWAYS AS (SHA2(path,256)) STORED UNIQUE",
          );
        if (t === "assets")
          defs.push(
            "INDEX assets_root (root_id(36))",
            "INDEX assets_created (created_ms)",
            "INDEX assets_captured (captured_ms)",
          );
        await conn.query(
          `CREATE TABLE IF NOT EXISTS ${t} (${defs.join(",")}) ENGINE=InnoDB`,
        );
        const [count] = await conn.query(`SELECT COUNT(*) n FROM ${t}`);
        if (count[0].n)
          throw error("目标数据库已含素材数据，未覆盖；请选择新的数据库");
      }
      await conn.beginTransaction();
      for (const t of tables) {
        migrationStep = {phase: "copy", table: t};
        const columns = snapshot[t].columns.map((col) => col.name);
        for (let i = 0; i < snapshot[t].rows.length; i += 50) {
          const rows = snapshot[t].rows.slice(i, i + 50);
          await conn.execute(
            `INSERT INTO ${t} (${columns.map((c) => "`" + c + "`").join(",")}) VALUES ${rows.map(() => `(${columns.map(() => "?").join(",")})`).join(",")}`,
            rows.flatMap((row) => columns.map((c) => row[c])),
          );
        }
        migrationStep = {phase: "verify", table: t};
        const [copied] = await conn.query(
          `SELECT ${columns.map((c) => "`" + c + "`").join(",")} FROM ${t} ORDER BY ${migrationOrder(t)}`,
        );
        // Upload snapshots were read using these same typed PKs (including numeric ordinal).
        const source = Object.hasOwn(UPLOAD_TABLES,t) ? snapshot[t].rows : [...snapshot[t].rows].sort((a, b) => {
          for (const key of migrationKeys(t)) { if (a[key] < b[key]) return -1; if (a[key] > b[key]) return 1; }
          return 0;
        });
        if (checksum(copied, columns) !== checksum(source, columns))
          throw error("迁移校验未通过，未切换数据库");
      }
      migrationStep = null;
      await conn.commit();
      const counts = Object.fromEntries(
        tables.map((t) => [t, snapshot[t].rows.length]),
      );
      const migratedAt = new Date().toISOString();
      const temp = this.configPath + ".tmp";
      await fs.writeFile(
        temp,
        JSON.stringify({ ...c, backup, counts, migratedAt }),
        { mode: 0o600 },
      );
      await fs.chmod(temp, 0o600);
      await fs.rename(temp, this.configPath);
      this.config = c;
      this.restartRequired = true;
      this.migrating = false;
      this.state = { status: "restart_required", lastSync: migratedAt, counts, error: "" };
      return this.publicState();
    } catch (e) {
      await conn?.rollback().catch(() => {});
      if (!this.restartRequired && previousQueryOnly !== undefined)
        sourceDb.pragma(`query_only = ${previousQueryOnly ? "ON" : "OFF"}`);
      this.state.status = "error";
      this.state.error = safeError(e, migrationStep);
      throw error(this.state.error);
    } finally {
      await conn?.end();
      this.migrating = false;
      this.lib.migrating = this.restartRequired;
      if (!this.restartRequired) this.lib.pump();
    }
  }
}
