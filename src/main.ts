import './presentation/styles/tokens.css';
import './presentation/styles/base.css';
import './presentation/styles/layout.css';
import './presentation/styles/components.css';
import { createAppContainer } from './infrastructure/adapters/factory';
import { startAppRouter } from './presentation/router/router';

const mount = document.getElementById('app');
if (!mount) {
  throw new Error('No se encontró el contenedor #app en el documento.');
}

const container = createAppContainer();
startAppRouter(container, mount);
