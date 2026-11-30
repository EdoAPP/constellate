// @ts-check

// Read mailmap-resolved emails only in memory for identity grouping. Never write them to history or diagnostics.
export const LOG_FORMAT = '%x00commit%x00%H%x00%ct%x00%aN%x00%aE%x00%s';

/** @typedef {{ path: string, from?: string, status: string, add: number, del: number }} LogChange */
/** @typedef {{ sha: string, at: number, name: string, email: string, subject: string, changes: LogChange[] }} LogCommit */

/** @param {AsyncIterable<string>} chunks */
async function* nulFields(chunks) {
  let pending = '';
  for await (const chunk of chunks) {
    const fields = (pending + chunk).split('\0');
    pending = fields.pop() ?? '';
    yield* fields;
  }
  if (pending) throw new Error('Git returned an incomplete history record.');
}

/** @param {AsyncIterable<string>} chunks @returns {AsyncGenerator<LogCommit>} */
export async function* parseLog(chunks) {
  const fields = nulFields(chunks);
  const next = async () => (await fields.next()).value;
  const required = async () => {
    const field = await next();
    if (field === undefined) throw new Error('Git returned an incomplete history record.');
    return field;
  };

  try {
    let field = await next();
    while (field !== undefined) {
      if (field !== '' || await required() !== 'commit') {
        throw new Error('Git returned an unexpected history record.');
      }
      const sha = await required();
      const at = Number(await required());
      const name = await required();
      const email = await required();
      const subject = await required();
      /** @type {LogChange[]} */
      const changes = [];

      // Git writes all raw entries first, then the numstat entries in the same order.
      field = (await next())?.replace(/^\n/, '');
      while (field?.startsWith(':')) {
        const status = / ([AMDRCTU])\d*$/.exec(field)?.[1];
        if (!status) throw new Error('Git returned an unexpected change status.');
        const path = await required();
        changes.push(status === 'R' || status === 'C'
          ? { status, from: path, path: await required(), add: 0, del: 0 }
          : { status, path, add: 0, del: 0 });
        field = await next();
      }

      for (const change of changes) {
        const stats = /^([0-9]+|-)\t([0-9]+|-)\t([\s\S]*)$/.exec(field ?? '');
        if (change.status === 'U' && stats?.[3] !== change.path) continue;
        if (!stats) throw new Error('Git returned a change without line counts.');
        const [, add, del, path] = stats;
        const from = path === '' ? await required() : undefined;
        const target = path === '' ? await required() : path;
        if (target !== change.path || from !== change.from) {
          throw new Error('Git returned mismatched change paths.');
        }
        change.add = add === '-' ? 0 : Number(add);
        change.del = del === '-' ? 0 : Number(del);
        field = await next();
      }
      yield { sha, at, name, email, subject, changes };
    }
  } finally {
    await fields.return(undefined);
  }
}
