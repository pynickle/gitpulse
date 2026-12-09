import { buildLinkedPaginationMeta } from '#server/utils/github-pagination';
import { normalizeMilestone, parseMilestoneListQuery } from '#server/utils/milestone-utils';
import { executeGitHubRequest, extractRepoParams } from '#server/utils/repo-route-utils';

export default definePrivateApiCoalescedEventHandler(async (event) => {
  const { owner, repo } = extractRepoParams(event);
  const { state, sort, direction, page, perPage } = parseMilestoneListQuery(getQuery(event));

  return executeGitHubRequest(
    event,
    async (octokit) => {
      const { data, headers } = await octokit.request('GET /repos/{owner}/{repo}/milestones', {
        owner,
        repo,
        state,
        sort,
        direction,
        page,
        per_page: perPage,
      });

      return {
        items: data.map((milestone) => normalizeMilestone(milestone)),
        pagination: buildLinkedPaginationMeta({
          page,
          perPage,
          linkHeader: headers.link,
        }),
      };
    },
    'Failed to fetch repository milestones'
  );
});
