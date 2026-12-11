import { render } from 'preact';
import { App } from './ui/App';
import { installGlobalHandlers, loadRemote } from './store/store';
import './ui/styles.css';

installGlobalHandlers();
render(<App />, document.getElementById('app')!);
void loadRemote();
