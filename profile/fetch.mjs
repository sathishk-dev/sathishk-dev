import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(__dirname, 'config.json');
const OUT_DIR = path.join(__dirname, 'data');
const OUT_FILE = path.join(OUT_DIR, 'github.json');

const token = process.env.GITHUB_TOKEN;
if (!token) {
  console.log('GITHUB_TOKEN is not set — skipping GitHub API fetch (existing data or sample data will be used).');
  process.exit(0);
}

const config = JSON.parse(await fs.readFile(CONFIG_PATH, 'utf8'));
const username = config.username;

if (!username) {
  throw new Error('Missing "username" in profile/config.json');
}

const OVERVIEW_QUERY = `
  query ProfileOverview($login: String!, $from: DateTime!, $to: DateTime!) {
    user(login: $login) {
      login
      name
      followers {
        totalCount
      }
      pullRequests(states: [OPEN, CLOSED, MERGED]) {
        totalCount
      }
      issues(states: [OPEN, CLOSED]) {
        totalCount
      }
      repositories(ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
        totalCount
      }
      pinnedItems(first: 6, types: [REPOSITORY]) {
        nodes {
          ... on Repository {
            name
            url
            description
            stargazerCount
            forkCount
            primaryLanguage {
              name
              color
            }
            repositoryTopics(first: 3) {
              nodes {
                topic {
                  name
                }
              }
            }
          }
        }
      }
      contributionsCollection(from: $from, to: $to) {
        totalCommitContributions
        restrictedContributionsCount
        totalPullRequestContributions
        totalIssueContributions
        totalRepositoryContributions
        contributionCalendar {
          totalContributions
          weeks {
            contributionDays {
              date
              contributionCount
              weekday
            }
          }
        }
      }
    }
  }
`;

const REPOS_QUERY = `
  query UserRepos($login: String!, $cursor: String) {
    user(login: $login) {
      repositories(
        first: 100
        after: $cursor
        ownerAffiliations: OWNER
        isFork: false
        privacy: PUBLIC
        orderBy: { field: UPDATED_AT, direction: DESC }
      ) {
        totalCount
        pageInfo {
          hasNextPage
          endCursor
        }
        nodes {
          name
          url
          description
          stargazerCount
          forkCount
          primaryLanguage {
            name
            color
          }
          repositoryTopics(first: 3) {
            nodes {
              topic {
                name
              }
            }
          }
          languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
            edges {
              size
              node {
                name
                color
              }
            }
          }
        }
      }
    }
  }
`;

async function graphql(query, variables) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': `${username}-profile-cards`,
    },
    body: JSON.stringify({ query, variables }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`GitHub GraphQL HTTP ${res.status}: ${body.slice(0, 400)}`);
  }

  const json = await res.json();
  if (json.errors && json.errors.length > 0) {
    throw new Error(`GitHub GraphQL error: ${JSON.stringify(json.errors)}`);
  }
  return json.data;
}

function computeStreaks(days) {
  let longest = { count: 0, start: null, end: null };
  let runCount = 0;
  let runStart = null;

  for (const day of days) {
    if (day.contributionCount > 0) {
      if (runCount === 0) runStart = day.date;
      runCount += 1;
      if (runCount > longest.count) {
        longest = { count: runCount, start: runStart, end: day.date };
      }
    } else {
      runCount = 0;
      runStart = null;
    }
  }

  // Current streak: walk backwards from the latest day.
  // If today has 0 contributions, allow yesterday to still hold an active streak.
  let idx = days.length - 1;
  if (idx >= 0 && days[idx].contributionCount === 0) {
    idx -= 1;
  }
  let currentCount = 0;
  let currentEnd = idx >= 0 && days[idx].contributionCount > 0 ? days[idx].date : null;
  let currentStart = currentEnd;
  while (idx >= 0 && days[idx].contributionCount > 0) {
    currentStart = days[idx].date;
    currentCount += 1;
    idx -= 1;
  }

  return {
    longest,
    current: {
      count: currentCount,
      start: currentStart,
      end: currentEnd,
    },
  };
}

console.log(`Fetching GitHub data for @${username}...`);
const toDate = new Date();
const fromDate = new Date(toDate);
fromDate.setUTCDate(fromDate.getUTCDate() - 365);
const overview = await graphql(OVERVIEW_QUERY, {
  login: username,
  from: fromDate.toISOString(),
  to: toDate.toISOString(),
});
const user = overview.user;
if (!user) {
  throw new Error(`GitHub user "${username}" not found.`);
}

let allRepos = [];
let cursor = null;
let hasNextPage = true;
while (hasNextPage) {
  const repoData = await graphql(REPOS_QUERY, { login: username, cursor });
  const conn = repoData.user.repositories;
  allRepos.push(...(conn.nodes ?? []));
  hasNextPage = conn.pageInfo.hasNextPage;
  cursor = conn.pageInfo.endCursor;
}

const langTotals = new Map();
let totalStars = 0;
let totalForks = 0;

for (const repo of allRepos) {
  totalStars += repo.stargazerCount ?? 0;
  totalForks += repo.forkCount ?? 0;
  for (const edge of repo.languages?.edges ?? []) {
    const name = edge.node.name;
    const prev = langTotals.get(name) ?? { name, color: edge.node.color || '#26A641', size: 0 };
    prev.size += edge.size;
    langTotals.set(name, prev);
  }
}

const mapRepo = (r) => ({
  name: r.name,
  url: r.url,
  description: r.description || '',
  stars: r.stargazerCount ?? 0,
  forks: r.forkCount ?? 0,
  primaryLanguage: r.primaryLanguage,
  topics: (r.repositoryTopics?.nodes ?? []).map((n) => n?.topic?.name).filter(Boolean),
});

const languages = [...langTotals.values()].sort((a, b) => b.size - a.size);
const totalLangBytes = languages.reduce((sum, l) => sum + l.size, 0);
const languagesWithPct = languages.map((l) => ({
  name: l.name,
  color: l.color,
  size: l.size,
  percent: totalLangBytes > 0 ? (l.size / totalLangBytes) * 100 : 0,
}));

const cc = user.contributionsCollection;
const calendar = cc.contributionCalendar;
const flatDays = calendar.weeks.flatMap((w) => w.contributionDays);
const streaks = computeStreaks(flatDays);

const payload = {
  isSample: false,
  fetchedAt: new Date().toISOString(),
  username: user.login,
  stats: {
    commits: (cc.totalCommitContributions ?? 0) + (cc.restrictedContributionsCount ?? 0),
    pullRequests: user.pullRequests.totalCount ?? 0,
    issues: user.issues.totalCount ?? 0,
    stars: totalStars,
    forks: totalForks,
    repos: user.repositories.totalCount ?? allRepos.length,
    followers: user.followers.totalCount ?? 0,
  },
  languages: languagesWithPct,
  totalLanguageBytes: totalLangBytes,
  calendar,
  streaks,
  pinnedRepos: (user.pinnedItems?.nodes ?? []).filter(Boolean).map(mapRepo),
  repos: allRepos.map(mapRepo),
};

await fs.mkdir(OUT_DIR, { recursive: true });
await fs.writeFile(OUT_FILE, JSON.stringify(payload, null, 2) + '\n', 'utf8');
console.log(`Saved GitHub data to ${path.relative(ROOT, OUT_FILE)} (${allRepos.length} repos, ${calendar.totalContributions} contributions).`);
