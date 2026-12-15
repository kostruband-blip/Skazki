// Минимальные типы embedded-postgres (пакет экспортирует типы только через
// exports-поле, недоступное при moduleResolution:node в tsconfig.test.json).
declare module 'embedded-postgres' {
  interface PostgresOptions {
    databaseDir: string;
    port: number;
    user: string;
    password: string;
    authMethod?: 'scram-sha-256' | 'password' | 'md5';
    persistent?: boolean;
    initdbFlags?: string[];
    postgresFlags?: string[];
  }
  export default class EmbeddedPostgres {
    constructor(options?: Partial<PostgresOptions>);
    initialise(): Promise<void>;
    start(): Promise<void>;
    stop(): Promise<void>;
    createDatabase(database: string): Promise<void>;
    getPgClient(database?: string, host?: string): import('pg').Client;
  }
}
