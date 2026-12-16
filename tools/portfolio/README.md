# Christopher Allport’s portfolio

The public site lives in [the portfolio folder](../../portfolio/index.html). It is a standalone HTML, CSS, and JavaScript site. The publishing workflow uploads only that folder to GitHub Pages. The League Hub application, APIs, IIS deployment, and databases are separate.

## Content and examples

The site contains a landing page and ten case studies. They cover Allport Codeworks, FairTurn, the reusable questionnaire framework, state identity integrations, Insight FirstLook, Allport’s League Hub, scholarship management, stipends, professional development planning, and the Move It logistics platform. The homepage also includes career progression, engineering leadership, and additional platform contributions.

Use direct descriptions of the owner’s contributions and supported project details. The questionnaire page includes a database responsibilities table, identity work has a contribution history, and the AI project distinguishes the owner’s leadership from the team’s implementation and product owner’s demonstration. Preserve that attribution when editing. Keep the League Hub context personal without inventing a founding story, and avoid generic slogans or repeated statements about what a project demonstrates.

The League Hub case study covers shared court assignments, QR entry into pickup sessions, rating estimates, backend modernization, browser testing, release checks, and Git coordination across development sessions. QR entry uses account sign in or an organizer confirmed request. Ratings reflect the available game history. Keep these distinctions when extending the copy, and describe planned features only after implementation is confirmed. The homepage also summarizes the owner’s internally demonstrated Targetprocess AI usage workflow.

The Allport Codeworks and FairTurn pages describe independent projects in development. The old DevCommand address forwards bookmarks and PDF links to the Codeworks case study. The gallery shows the operations overview, a project plan, worker assignments and a mobile decision from the application with sample data. Visitors can enlarge each image and move between images with the controls or arrow keys. It never connects to the private dashboard or a model. Keep personal details, browser chrome and access information out of these images. The FairTurn example uses fictional participants and computes a split locally in integer cents. It stores no expenses. Keep private repositories, personal records and operational access details out of the site.

The interactive examples use fictional data. The identity and document review examples have prepared outcomes. They do not authenticate users, contact identity providers, upload documents, or call AI services. The league example displays three fixed sample rounds rather than duplicating the application’s assignment engine. The questionnaire example validates locally and does not persist answers. The training eligibility example uses fictional rules and records to explain date windows and duplicate exclusion. The logistics example changes a fictional page list in the current browser session. Scholarship and professional development illustrations are static conceptual examples.

## Ready to use example images

These images were captured from the original working demonstrations. Their illustrative labels are part of each image.

1. [Questionnaire example](../../portfolio/assets/examples/questionnaire.png)
2. [Identity example](../../portfolio/assets/examples/identity.png)
3. [Document review example](../../portfolio/assets/examples/firstlook.png)
4. [League draw example](../../portfolio/assets/examples/leaguehub.png)
5. [Scholarship example](../../portfolio/assets/examples/scholarship.png)
6. [Training eligibility example](../../portfolio/assets/examples/stipends.png)
7. [Professional development example](../../portfolio/assets/examples/professionaldevelopment.png)
8. [Page configuration example](../../portfolio/assets/examples/logistics.png)

## Local development

Open the portfolio folder with a local static preview server, such as Visual Studio Code Live Server. No database, application server, npm installation, or production machine is needed for the portfolio.

Run `node tools/portfolio/check.cjs` from the repository root to validate local links, anchors, HTML identifiers, and JavaScript syntax.

For the browser regression, install the existing functional test dependencies and run `node tools/portfolio/browser-check.cjs`. It starts and stops its own static server. The optional `PORTFOLIO_BROWSER_EXECUTABLE` setting selects a locally installed Chromium browser. Screenshots are written to the directory selected by `PORTFOLIO_SCREENSHOTS` or to a temporary directory. They are not collected from company or production applications.

## Publishing the first version

1. Review and merge the portfolio pull request.
2. Open [GitHub Pages settings](https://github.com/allport3333/LeagueScrambler/settings/pages). Under Build and deployment, choose GitHub Actions as the source.
3. Open [the publishing workflow](https://github.com/allport3333/LeagueScrambler/actions/workflows/portfolio-pages.yml) and run it on master. Later changes under the portfolio folder publish automatically after they reach master.
4. Verify the address displayed by GitHub Pages. With the current repository name and no custom domain configured, the expected default address is https://allport3333.github.io/LeagueScrambler/.
5. In GitHub Pages settings, set the custom domain to `portfolio.allportsleaguehub.com` before creating its DNS record. In the DNS account that manages allportsleaguehub.com, add one CNAME record with name `portfolio` and target `allport3333.github.io`. The target contains no protocol or repository path. Preserve the existing root domain and other records. If GitHub offers domain verification, complete that step before assigning the domain.
6. When GitHub confirms the DNS configuration and the certificate is available, enable Enforce HTTPS. Verify the landing page, case studies at the custom domain.

All internal site links are relative, so the same files work at the default project URL and the custom subdomain. The workflow does not deploy the .NET application or change IIS. With the Actions publishing source, the custom domain is managed in Pages settings; a CNAME file is not required.

GitHub references: [Static site creation](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site), [Custom publishing workflows](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages), [Custom domain configuration](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site).

## Updating the portfolio

Edit the case study HTML and its matching script for an example. Shared appearance is in the site stylesheet. The public résumé is linked from the landing page and stored as `portfolio/assets/Christopher_Allport_Resume.pdf`. This version includes the owner’s email address and omits the phone number. Replace that file to update the download while preserving the links. Keep any new example visibly labeled and describe measured outcomes only when evidence supports them.

Keep client records, company screenshots, proprietary source, private documents and credentials out of this site. No company assets are needed to extend the current examples.
