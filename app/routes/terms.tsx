import { Link } from "react-router";
import type { Route } from "./+types/terms";
import { SelfHostedLegal } from "~/components/marketing/SelfHostedLegal";

export const meta: Route.MetaFunction = () => [
  { title: "Terms of Service · AutoBlog" },
  { name: "description", content: "Terms for this self-hosted AutoBlog server." },
];

export default function Terms() {
  return (
    <SelfHostedLegal title="Terms of" highlight="service" lead="Who is responsible for this AutoBlog server.">
      <p>
        AutoBlog is open-source software. This copy is run by an independent operator. The operator decides who may use it, sets the terms of use, and is responsible for the content it publishes and the AI providers it connects to.
      </p>
      <p>
        If you run this server: replace this page with your own terms before you let other people sign up. Edit <strong>app/routes/terms.tsx</strong>.
      </p>
      <p>
        AI-written posts can contain mistakes. Whoever publishes a post on their site is responsible for checking it. See also the <Link to="/privacy">privacy page</Link>.
      </p>
      <p>
        The software is provided under the GNU Affero General Public License v3.0, without any warranty. The license is in the <strong>LICENSE</strong> file of the source repository.
      </p>
    </SelfHostedLegal>
  );
}
