// Reads public GitHub data into data/github.json. Needs GITHUB_TOKEN.
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const here = new URL('./', import.meta.url);
const { username } = JSON.parse(await readFile(new URL('config.json', here), 'utf8'));
const token = process.env.GITHUB_TOKEN;

if (!token) {
  console.log('No GITHUB_TOKEN set, skipping the fetch. The cards will use sample data.');
  process.exit(0);
}

async function gql(query, variables) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'user-agent': 'profile-cards' },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json().catch(() => ({}));
  // Fail loudly: rendering after a failed fetch would publish sample data.
  if (!res.ok || json.errors) throw new Error(`GitHub API ${res.status}: ${JSON.stringify(json.errors ?? json)}`);
  return json.data;
}

// Search with is:public, so a personal token never counts private work.
const { user, prs, issues } = await gql(`query($login: String!, $prs: String!, $issues: String!) {
  prs: search(type: ISSUE, query: $prs) { issueCount }
  issues: search(type: ISSUE, query: $issues) { issueCount }
  user(login: $login) {
    followers { totalCount }
    contributionsCollection {
      contributionYears
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount contributionLevel weekday } }
      }
    }
  }
}`, { login: username, prs: `is:pr is:public author:${username}`, issues: `is:issue is:public author:${username}` });
if (!user) throw new Error(`No GitHub user called ${username}`);

const years = user.contributionsCollection.contributionYears;
let commits = 0;
if (years.length) {
  const parts = years.map((y) =>
    `y${y}: contributionsCollection(from: "${y}-01-01T00:00:00Z", to: "${y}-12-31T23:59:59Z") { totalCommitContributions }`);
  const perYear = await gql(`query($login: String!) { user(login: $login) { ${parts.join('\n')} } }`, { login: username });
  commits = Object.values(perYear.user).reduce((n, y) => n + y.totalCommitContributions, 0);
}

const repos = [];
for (let after = null; ;) {
  const page = (await gql(`query($login: String!, $after: String) {
    user(login: $login) {
      repositories(first: 100, after: $after, ownerAffiliations: OWNER, privacy: PUBLIC, isFork: false) {
        pageInfo { hasNextPage endCursor }
        nodes { stargazerCount languages(first: 50) { edges { size node { name } } } }
      }
    }
  }`, { login: username, after })).user.repositories;
  repos.push(...page.nodes);
  if (!page.pageInfo.hasNextPage) break;
  after = page.pageInfo.endCursor;
}

const languages = {};
for (const r of repos) for (const { size, node } of r.languages.edges) languages[node.name] = (languages[node.name] ?? 0) + size;

const LEVEL = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };
const calendar = user.contributionsCollection.contributionCalendar;
const data = {
  stats: {
    commits,
    prs: prs.issueCount,
    issues: issues.issueCount,
    stars: repos.reduce((n, r) => n + r.stargazerCount, 0),
    repos: repos.length,
    followers: user.followers.totalCount,
  },
  languages,
  total: calendar.totalContributions,
  weeks: calendar.weeks.map((w) => w.contributionDays.map((d) => ({
    date: d.date, count: d.contributionCount, level: LEVEL[d.contributionLevel], weekday: d.weekday,
  }))),
};

await mkdir(new URL('data/', here), { recursive: true });
await writeFile(new URL('data/github.json', here), JSON.stringify(data, null, 2));
console.log(`Saved data for ${username}:`, data.stats, languages);
