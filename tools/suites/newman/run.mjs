import newman from "newman";
import { readFileSync } from "node:fs";
import { withFixture } from "./fixture.mjs";

await withFixture(
  (url) =>
    new Promise((resolve, reject) => {
      const report = "/tmp/newman-results.json";
      newman.run(
        {
          collection: {
            info: {
              name: "Checkout",
              schema:
                "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
            },
            item: [
              {
                name: "Checkout",
                request: { method: "GET", url },
                event: [
                  {
                    listen: "test",
                    script: {
                      type: "text/javascript",
                      exec: [
                        'pm.test("Checkout", () => pm.response.to.have.status(200));',
                      ],
                    },
                  },
                ],
              },
            ],
          },
          reporters: ["json"],
          reporter: { json: { export: report } },
        },
        (error, summary) => {
          if (error) return reject(error);
          if (summary.run.stats.assertions.total !== 1)
            return reject(new Error("Incomplete Newman run"));
          process.stdout.write(readFileSync(report));
          resolve();
        },
      );
    }),
);
