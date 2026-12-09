import { buildLinkedPaginationMeta } from '#server/utils/github-pagination';
import { normalizeMilestoneIssue, parseMilestoneIssuesQuery } from '#server/utils/milestone-utils';
import { executeGitHubRequest, extractMilestoneRouteParams } from '#server/utils/repo-route-utils';

export default definePrivateApiCoalescedEventHandler(async (event) => {
  const { owner, repo, milestoneNumber } = extractMilestoneRouteParams(event);
  const { state, sort, direction, page, perPage } = parseMilestoneIssuesQuery(getQuery(event));

  return executeGitHubRequest(
    event,
    async (octokit) => {
      const { data, headers } = await octokit.request('GET /repos/{owner}/{repo}/issues', {
        owner,
        repo,
        milestone: String(milestoneNumber),
        state,
        sort,
        direction,
        page,
        per_page: perPage,
      });

      return {
        items: data.map((item) => normalizeMilestoneIssue(item, owner, repo)),
        pagination: buildLinkedPaginationMeta({
          page,
          perPage,
          linkHeader: headers.link,
        }),
      };
    },
    'Failed to fetch milestone issues'
  );
});
