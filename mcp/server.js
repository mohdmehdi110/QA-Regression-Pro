import { McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import * as z from 'zod/v4';

function createServer() {
  const server = new McpServer({
    name: 'qa-regression-server',
    version: '1.0.0'
  });

  server.registerTool(
    'check_qa_status',
    {
      description: 'Check QA Regression project status',
      inputSchema: z.object({
        projectName: z.string()
      })
    },
    async ({ projectName }) => ({
        
      content: [
        {
          type: 'text',
          text: `${projectName} MCP server is working successfully!`
        }
      ]
    })
  );

  return server;
}

serveStdio(createServer);