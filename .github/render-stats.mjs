import { writeFile } from "node:fs/promises";

const login = process.env.GH_LOGIN;
const token = process.env.GH_TOKEN;
if (!login || !token) throw new Error("GH_LOGIN and GH_TOKEN are required");

async function graphql(query, variables) {
    const response = await fetch("https://api.github.com/graphql", {
        method: "POST",
        headers: {
            authorization: "Bearer " + token,
            "content-type": "application/json",
            "user-agent": "github-profile-graphics",
        },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error("GitHub API returned HTTP " + response.status);
    const result = await response.json();
    if (result.errors?.length) throw new Error(result.errors.map(error => error.message).join("\n"));
    return result.data.user;
}

const { contributionsCollection: activity } = await graphql(`
    query ($login: String!) {
        user(login: $login) {
            contributionsCollection {
                totalCommitContributions
                totalIssueContributions
                totalPullRequestContributions
                contributionCalendar {
                    totalContributions
                    weeks { contributionDays { contributionCount date } }
                }
            }
        }
    }
`, { login });

const repositoriesQuery = `
    query ($login: String!, $cursor: String) {
        user(login: $login) {
            repositories(first: 30, after: $cursor, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
                totalCount
                pageInfo { hasNextPage endCursor }
                nodes {
                    stargazerCount
                    languages(first: 10, orderBy: {field: SIZE, direction: DESC}) {
                        totalSize
                        edges { size node { name } }
                    }
                }
            }
        }
    }
`;

const languages = new Map();
let totalBytes = 0;
let totalStars = 0;
let totalRepositories = 0;
let cursor = null;
do {
    const { repositories } = await graphql(repositoriesQuery, { login, cursor });
    totalRepositories = repositories.totalCount;
    for (const repo of repositories.nodes) {
        totalStars += repo.stargazerCount;
        totalBytes += repo.languages.totalSize;
        for (const { size, node } of repo.languages.edges) {
            languages.set(node.name, (languages.get(node.name) ?? 0) + size);
        }
    }
    cursor = repositories.pageInfo.hasNextPage ? repositories.pageInfo.endCursor : null;
} while (cursor);

const { weeks, totalContributions } = activity.contributionCalendar;
const days = weeks.flatMap(week => week.contributionDays);
let streak = 0;
let longest = 0;
for (const day of days) {
    streak = day.contributionCount > 0 ? streak + 1 : 0;
    longest = Math.max(longest, streak);
}
const streakDays = days.at(-1)?.contributionCount === 0 ? days.slice(0, -1) : days;
let current = 0;
for (const day of [...streakDays].reverse()) {
    if (day.contributionCount === 0) break;
    current++;
}

const escape = value => String(value).replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
const colors = ["#9f87ff", "#6db1ff", "#53d6c6", "#f49cc2", "#acb6db"];
const ranked = [...languages].sort((a, b) => b[1] - a[1]).slice(0, 4);
const other = totalBytes - ranked.reduce((sum, [, size]) => sum + size, 0);
if (other > 0) ranked.push(["Other", other]);

const languageBars = ranked.map(([name, size], index) => {
    const share = size / totalBytes;
    const y = 124 + index * 36;
    return `<text x="510" y="${y}" class="label">${escape(name)}</text>
        <text x="872" y="${y}" text-anchor="end" class="label">${(share * 100).toFixed(1)}%</text>
        <rect x="510" y="${y + 8}" width="362" height="4" rx="2" fill="#34364a"/>
        <rect x="510" y="${y + 8}" width="${362 * share}" height="4" rx="2" fill="${colors[index]}"/>`;
}).join("\n") || '<text x="510" y="130" class="label">No public repository languages yet.</text>';

const totals = weeks.map(week => week.contributionDays.reduce((sum, day) => sum + day.contributionCount, 0));
const max = Math.max(1, ...totals);
const points = totals.map((value, index) => {
    const x = 56 + 808 * index / Math.max(1, totals.length - 1);
    return x.toFixed(2) + "," + (622 - 136 * value / max).toFixed(2);
}).join(" ");
const area = points ? `<polygon points="56,622 ${points} 864,622" fill="url(#area)"/>
    <polyline points="${points}" fill="none" stroke="#af93ff" stroke-width="2.5"/>` : "";

const number = new Intl.NumberFormat("en-US");
const summary = [
    ["Stars earned", totalStars],
    ["Public repositories", totalRepositories],
    ["Commits in the last year", activity.totalCommitContributions],
    ["Pull requests in the last year", activity.totalPullRequestContributions],
    ["Issues opened in the last year", activity.totalIssueContributions],
].map(([label, count], index) => {
    const y = 126 + index * 34;
    return `<text x="46" y="${y}" class="label">${label}</text>
        <text x="425" y="${y}" text-anchor="end" class="value">${number.format(count)}</text>`;
}).join("\n");

const streaks = [
    ["Contributions · last year", totalContributions],
    ["Current streak · days", current],
    ["Longest streak · days", longest],
].map(([label, count], index) => {
    const x = 168 + index * 292;
    return `<g text-anchor="middle">
        <text x="${x}" y="363" class="large">${number.format(count)}</text>
        <text x="${x}" y="393" class="label">${label}</text>
    </g>`;
}).join("\n");

await writeFile("assets/github-stats.svg", `<svg xmlns="http://www.w3.org/2000/svg" width="920" height="686" viewBox="0 0 920 686">
    <title>Vsevolod Kravtsov's GitHub statistics</title>
    <defs>
        <linearGradient id="area" x2="0" y2="1"><stop stop-color="#aa89ff" stop-opacity=".7"/><stop offset="1" stop-color="#aa89ff" stop-opacity=".08"/></linearGradient>
        <style>
            text {font-family:system-ui,sans-serif}
            .panel {fill:#191a28;stroke:#313347}
            .title {fill:#e2dcfa;font-weight:650;font-size:23px}
            .label {fill:#c5c6e0;font-size:16px}
            .value {fill:#8bbcff;font-size:19px;font-weight:650}
            .large {fill:#ac95ff;font-size:44px;font-weight:700}
        </style>
    </defs>
    <rect width="920" height="686" rx="18" fill="#11121b"/>
    <rect x="22" y="22" width="430" height="276" rx="12" class="panel"/>
    <rect x="486" y="22" width="412" height="276" rx="12" class="panel"/>
    <rect x="22" y="314" width="876" height="104" rx="12" class="panel"/>
    <rect x="22" y="434" width="876" height="230" rx="12" class="panel"/>
    <path d="M314 334v64m292-64v64 M56 486h808m-808 45h808m-808 45h808m-808 46h808" stroke="#34364a" fill="none"/>
    <text x="46" y="60" class="title">Vsevolod Kravtsov</text>
    <text x="46" y="88" class="label">@${escape(login)} · GitHub overview</text>
    <text x="510" y="60" class="title">Top languages</text>
    <text x="510" y="88" class="label">By code size in public repositories</text>
    ${summary}
    ${languageBars}
    ${streaks}
    <text x="46" y="469" class="title">Weekly activity</text>
    <text x="872" y="468" text-anchor="end" class="label">Past year · peak ${number.format(max === 1 ? Math.max(0, ...totals) : max)}</text>
    ${area}
    <text x="56" y="648" class="label">${escape(days[0]?.date ?? "")}</text>
    <text x="864" y="648" text-anchor="end" class="label">${escape(days.at(-1)?.date ?? "")}</text>
</svg>\n`);
