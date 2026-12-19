export const REVIEW_BASE_TABLES = ['director_review_versions', 'director_review_requests',
  'director_review_timings', 'director_review_snapshots'];
export const REVIEW_EDIT_TABLES = ['director_review_mappings', 'director_review_notes', 'director_review_note_revisions'];
export const REVIEW_TABLES = [...REVIEW_BASE_TABLES,...REVIEW_EDIT_TABLES];
export const reviewColumns = ['id', 'project_id', 'source_id', 'version_id', 'revision', 'created_at', 'data_json'];
export function reviewColumnType(name) {
  if (['revision', 'created_at'].includes(name)) return 'BIGINT';
  return name === 'data_json' ? 'LONGTEXT' : name === 'id' ? 'VARCHAR(36) PRIMARY KEY' : 'VARCHAR(36)';
}

export function reviewSchema(mysql) {
  return REVIEW_TABLES.map(table=>{
    const columns=reviewColumns.map(name=>{
      const type=mysql?reviewColumnType(name)
        : name==='id'?'TEXT PRIMARY KEY':['revision','created_at'].includes(name)?'INTEGER':'TEXT';
      return `${name} ${type} NOT NULL`;
    });
    return `CREATE TABLE IF NOT EXISTS ${table} (${columns.join(', ')})${mysql?' ENGINE=InnoDB':''}`;
  });
}

export function ensureReviewSchema(db) {
  for(const sql of reviewSchema(db.kind==='mysql')) db.exec(sql);
}
