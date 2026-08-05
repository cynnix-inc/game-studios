// In-memory mock for the supabase-js client used by the Supabase Edge Functions.
// Jest maps the Deno URL import 'https://esm.sh/@supabase/supabase-js@2.49.1' to this file
// (see jest.config.cjs moduleNameMapper), so the edge handlers can be exercised directly.
//
// Tests drive DB behavior through __setDispatcher and inspect what the handlers did through
// __getQueryCalls. Each recorded call notes whether the issuing client forwards the caller's
// Authorization header, which is how tests assert DB writes run on the service-role client.

export type MockQueryCall = {
  table: string;
  op: 'select' | 'insert' | 'update' | 'upsert';
  values?: unknown;
  options?: unknown;
  filters: Array<{ column: string; value: unknown }>;
  terminal: 'single' | 'maybeSingle' | 'await';
  clientForwardsAuthHeader: boolean;
};

export type MockQueryResult = {
  data: unknown;
  error: { code?: string; message?: string } | null;
};

type AuthGetUserResult = {
  data: { user: { id: string } | null };
  error: { message: string } | null;
};

let dispatcher: (call: MockQueryCall) => MockQueryResult = () => ({ data: null, error: null });
let authUserResult: AuthGetUserResult = { data: { user: null }, error: { message: 'no user configured' } };

const queryCalls: MockQueryCall[] = [];
const getUserCalls: Array<{ clientForwardsAuthHeader: boolean }> = [];
const createClientCalls: Array<{ url: string; key: string; forwardsAuthHeader: boolean }> = [];

export function __reset(): void {
  dispatcher = () => ({ data: null, error: null });
  authUserResult = { data: { user: null }, error: { message: 'no user configured' } };
  queryCalls.length = 0;
  getUserCalls.length = 0;
  createClientCalls.length = 0;
}

export function __setDispatcher(fn: (call: MockQueryCall) => MockQueryResult): void {
  dispatcher = fn;
}

export function __setAuthUser(userId: string | null): void {
  authUserResult = userId
    ? { data: { user: { id: userId } }, error: null }
    : { data: { user: null }, error: { message: 'invalid token' } };
}

export function __getQueryCalls(): MockQueryCall[] {
  return queryCalls;
}

export function __getGetUserCalls(): Array<{ clientForwardsAuthHeader: boolean }> {
  return getUserCalls;
}

export function __getCreateClientCalls(): Array<{ url: string; key: string; forwardsAuthHeader: boolean }> {
  return createClientCalls;
}

class MockQueryBuilder implements PromiseLike<MockQueryResult> {
  private readonly call: MockQueryCall;
  private opSet = false;
  private dispatched: Promise<MockQueryResult> | null = null;

  constructor(table: string, clientForwardsAuthHeader: boolean) {
    this.call = {
      table,
      op: 'select',
      values: undefined,
      options: undefined,
      filters: [],
      terminal: 'await',
      clientForwardsAuthHeader,
    };
  }

  // The column list is accepted to match supabase-js's signature at call sites, but
  // this mock records only the operation, so it is intentionally not read.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  select(_columns?: string): this {
    if (!this.opSet) {
      this.call.op = 'select';
      this.opSet = true;
    }
    return this;
  }

  insert(values: unknown): this {
    this.call.op = 'insert';
    this.call.values = values;
    this.opSet = true;
    return this;
  }

  update(values: unknown): this {
    this.call.op = 'update';
    this.call.values = values;
    this.opSet = true;
    return this;
  }

  upsert(values: unknown, options?: unknown): this {
    this.call.op = 'upsert';
    this.call.values = values;
    this.call.options = options;
    this.opSet = true;
    return this;
  }

  eq(column: string, value: unknown): this {
    this.call.filters.push({ column, value });
    return this;
  }

  maybeSingle(): Promise<MockQueryResult> {
    this.call.terminal = 'maybeSingle';
    return this.dispatch();
  }

  single(): Promise<MockQueryResult> {
    this.call.terminal = 'single';
    return this.dispatch();
  }

  // Support `await builder` without a terminal call (e.g. `.update(...).eq(...)`).
  then<TResult1 = MockQueryResult, TResult2 = never>(
    onfulfilled?: ((value: MockQueryResult) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return this.dispatch().then(onfulfilled, onrejected);
  }

  private dispatch(): Promise<MockQueryResult> {
    if (!this.dispatched) {
      queryCalls.push(this.call);
      this.dispatched = Promise.resolve(dispatcher(this.call));
    }
    return this.dispatched;
  }
}

export function createClient(
  url: string,
  key: string,
  options?: { global?: { headers?: Record<string, string> } },
): {
  auth: { getUser: () => Promise<AuthGetUserResult> };
  from: (table: string) => MockQueryBuilder;
} {
  const headers = options?.global?.headers ?? {};
  const forwardsAuthHeader = 'Authorization' in headers || 'authorization' in headers;
  createClientCalls.push({ url, key, forwardsAuthHeader });
  return {
    auth: {
      getUser: async () => {
        getUserCalls.push({ clientForwardsAuthHeader: forwardsAuthHeader });
        return authUserResult;
      },
    },
    from: (table: string) => new MockQueryBuilder(table, forwardsAuthHeader),
  };
}
