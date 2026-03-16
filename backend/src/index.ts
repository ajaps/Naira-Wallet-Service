import app from './app';
import { config } from './config';

const PORT = config.port;

app.listen(PORT, () => {
  console.log(`Wallet service running on http://localhost:${PORT}`);
});

export default app;
