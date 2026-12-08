import axios from 'axios';
import { noteFailedRequest } from '../utils/connectionDownReports';

const api = axios.create({ baseURL: '', timeout: 30_000 });

api.interceptors.response.use(
  (res) => {
    if (res.data && res.data.success === false) {
      noteFailedRequest(res.config, res.data);
      throw new Error(res.data.errorMessage ?? 'Unknown error');
    }
    return res;
  },
  (err) => {
    noteFailedRequest(err.config, err.response?.data);
    const msg =
      err.response?.data?.errorMessage ??
      err.response?.data?.message ??
      err.message ??
      'Network error';
    throw new Error(msg);
  },
);

export default api;
